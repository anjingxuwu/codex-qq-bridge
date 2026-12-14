import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {existsSync,realpathSync} from 'node:fs';
import {join,normalize,parse} from 'node:path';
import {settings,root,log} from './common.mjs';
import {validRoute,uuid} from './result.mjs';

function executable(){
 const ok=path=>typeof path==='string'&&/^[A-Z]:\\Program Files\\WindowsApps\\OpenAI\.Codex_[0-9.]+_x64__2p2nqsd0c76g0\\app\\resources\\codex\.exe$/i.test(path)&&existsSync(path);
 if(ok(settings.codex))return settings.codex;
 const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const dir=execFileSync(ps,['-NoProfile','-NonInteractive','-Command','(Get-AppxPackage -Name OpenAI.Codex).InstallLocation'],{encoding:'utf8',windowsHide:true,timeout:15000}).trim();
 const next=join(dir,'app','resources','codex.exe');
 if(!ok(next))throw Error('CODEX_PATH');
 return next;
}
const normal=x=>normalize(String(x).replace(/^\\\\\?\\/,'')).replace(/\\+$/,'').toLowerCase();
export function checkThread(t,r){
 if(!validRoute(r)||!t||t.id!==r.threadId||t.ephemeral||t.parentThreadId||t.agentRole||normal(t.cwd)!==normal(r.cwd))throw Error('WRONG_THREAD');
 if(t.status?.type==='active')throw Error('THREAD_BUSY');
}
export function checkTurn(t){
 if(!t||t.status==='inProgress')throw Error('THREAD_BUSY');
}
export function approvalReply(method){
 if(['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(method))return {decision:'decline'};
 if(method==='item/permissions/requestApproval')return {permissions:{},scope:'turn'};
 return null;
}
export async function submitToDesktop(rpc,threadId,text,control,audit=log){
 if(control.interrupted)throw Error('CANCELLED');
 const clientUserMessageId=randomUUID();
 const {queuedSubmission:q}=await rpc('thread/queue/add',{threadId,
   input:[{type:'text',text,text_elements:[]}],clientUserMessageId});
 if(!q?.id)throw Error('QUEUE_UNKNOWN');
 audit({kind:'codex',code:'DESKTOP_QUEUED'});
 control.desktop=true;
 // The existing desktop writer consumes the official queue. It owns approvals,
 // activity and the final Stop hook. Do not create another turn or writer.
 for(let attempt=0;attempt<12;attempt++){
   await sleep(attempt<3?300:1000);
   const page=await rpc('thread/queue/list',{threadId,limit:100});
   if(!page.nextCursor&&!page.data.some(m=>m.id===q.id)){
     audit({kind:'codex',code:'DESKTOP_CONSUMED'});
     return {desktopQueue:true};
   }
   if(control.interrupted)break;
 }
 return {desktopQueue:true,waiting:true};
}
export async function runTask(route,text,control,{probe=false}={}){
 if(!validRoute(route))throw Error('WRONG_THREAD');
 const {cwd,threadId}=route;
 const real=realpathSync.native(cwd);
 if(normal(cwd)!==normal(real)||normal(cwd)===normal(parse(cwd).root)||normal(cwd).startsWith(normal(join(root,'..'))+'\\')||normal(cwd)===normal(join(root,'..')))throw Error('WORKSPACE');
 const proc=spawn(executable(),['app-server','--listen','stdio://'],{cwd:root,windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});
 const calls=new Map();
 let seq=0,turnId,done,finished=false,blocked=false,finish,finalAnswer='',legacy='',closed=false;
 const completion=new Promise(resolve=>{finish=resolve;});
 function fail(){
  closed=true;
  for(const c of calls.values()){clearTimeout(c.timer);c.reject(Error('CODEX_EXIT'));}
  calls.clear();finish(null);
 }
 proc.stderr.resume();
 proc.stdin.on('error',fail);proc.on('error',fail);proc.on('exit',fail);
 const write=x=>{if(!closed)proc.stdin.write(JSON.stringify(x)+'\n');};
 function rpc(method,params){
  if(closed)return Promise.reject(Error('CODEX_EXIT'));
  const id=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{calls.delete(id);reject(Error('RPC_TIMEOUT'));},70000);
    calls.set(id,{resolve,reject,timer,method});write({id,method,params});
  });
 }
 createInterface({input:proc.stdout}).on('line',line=>{
   let x;
   try{x=JSON.parse(line);}catch{return;}
   if(x.method&&x.id!=null){
     const result=approvalReply(x.method);
     blocked=true;
     write(result?{id:x.id,result}:{id:x.id,error:{code:-32601,message:'Desktop interaction required'}});
     return;
   }
   if(x.id!=null){
     const call=calls.get(x.id);if(!call)return;
     calls.delete(x.id);clearTimeout(call.timer);
     if(x.error){
       if(call.method==='thread/resume'&&x.error.code===-32600&&/already has an active writer/i.test(x.error.message)){
         call.reject(Error('DESKTOP_WRITER'));return;
       }
       log({kind:'codex',code:'RPC_ERROR',method:call.method,number:Number(x.error.code)});
       call.reject(Error('RPC_ERROR'));
     }else call.resolve(x.result);
     return;
   }
   const p=x.params;
   if(!turnId||p?.threadId!==threadId)return;
   if(x.method==='item/completed'&&p.turnId===turnId&&p.item?.type==='agentMessage'){
     if(p.item.phase==='final_answer')finalAnswer=p.item.text;
     if(!p.item.phase)legacy=p.item.text;
   }
   if(x.method==='turn/completed'&&p.turn?.id===turnId){finished=true;finish(p.turn);}
 });
 control.cancel=async()=>{
   control.interrupted=true;
   if(turnId&&!finished)await rpc('turn/interrupt',{threadId,turnId}).catch(()=>{});
 };
 let deadline,force;
 try{
  await rpc('initialize',{clientInfo:{name:'codex_qq_private',version:'1.0.0'},capabilities:{experimentalApi:true}});
  write({method:'initialized',params:{}});
  const read=await rpc('thread/read',{threadId,includeTurns:false});
  checkThread(read.thread,route);
  const page=await rpc('thread/turns/list',{threadId,limit:1,sortDirection:'desc',itemsView:'summary'});
  const last=page.data?.[0];
  checkTurn(last);
  if(last.id!==route.turnId&&last.status==='completed')throw Error('STALE');
  if(probe)return {ok:true,code:'THREAD_FOUND'};
  let res;
  try{
    res=await rpc('thread/resume',{threadId,excludeTurns:true,cwd,runtimeWorkspaceRoots:[cwd],
      approvalPolicy:'on-request',approvalsReviewer:'user',config:{notify:[]}});
  }catch(e){
    if(e.message!=='DESKTOP_WRITER')throw e;
    return await submitToDesktop(rpc,threadId,text,control);
  }
  checkThread(res.thread,route);
  if(!['workspaceWrite','readOnly'].includes(res.sandbox?.type)||res.sandbox.networkAccess===true)throw Error('SANDBOX');
  if(control.interrupted)throw Error('CANCELLED');
  const start=await rpc('turn/start',{threadId,input:[{type:'text',text,text_elements:[]}],cwd,
     approvalPolicy:'on-request',approvalsReviewer:'user',
     sandboxPolicy:res.sandbox.type==='readOnly'?{type:'readOnly',networkAccess:false}:
       {type:'workspaceWrite',writableRoots:[cwd],networkAccess:false,excludeTmpdirEnvVar:true,excludeSlashTmp:true}});
  turnId=start.turn?.id;
  if(!uuid(turnId))throw Error('NO_TURN');
  log({kind:'codex',code:'TURN_STARTED'});
  if(control.interrupted)void control.cancel();
  deadline=setTimeout(()=>{void control.cancel();force=setTimeout(()=>finish(null),30000);},2*60*60*1000);
  done=await completion;
  if(!done)throw Error('CODEX_EXIT');
  const status=done.status;
  const answer=finalAnswer||legacy;
  return {hook_event_name:status==='interrupted'?'Interrupt':'Stop',session_id:threadId,turn_id:turnId,cwd,
    model:res.model,last_assistant_message:answer,status,
    ...(status==='failed'&&!answer?{error:blocked?'权限不足':String(done.error?.message??'任务未完成')}:{})};
 }finally{
  clearTimeout(deadline);clearTimeout(force);
  control.cancel=null;
  proc.stdin.end();
  setTimeout(()=>{if(!closed)proc.kill();},8000).unref();
 }
}

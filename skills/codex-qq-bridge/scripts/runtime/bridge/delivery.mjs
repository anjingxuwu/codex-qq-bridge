import { readFileSync,writeFileSync,renameSync,existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { root, disabled, log, logfile, sig, valid } from './common.mjs';
import { send,redactKnown } from './qq.mjs';
import { sanitize,splitText } from './fulltext.mjs';
import { validRoute,turnKey } from './result.mjs';

const saved=join(root,'config','last-thread.json');
const sent=new Map(), times=[];
const day=86400000;
let queue=Promise.resolve(),pending=0,latest=null,routeBlocked=false;
for(const file of [logfile+'.1',logfile]){
  if(!existsSync(file))continue;
  for(const line of readFileSync(file,'utf8').split('\n')){
    try{
      const e=JSON.parse(line);
      if(e.kind==='send'&&e.id&&Date.now()-Date.parse(e.at)<day){
        latest={at:e.at,ok:e.ok,code:e.code,qqCode:e.qqCode,parts:e.parts,delivered:e.delivered};
        sent.set(e.id,{time:Date.parse(e.at),result:Promise.resolve(latest)});
      }
    }catch{}
  }
}
export function route(){
 if(routeBlocked)return null;
 try{
  const {value,mac}=JSON.parse(readFileSync(saved,'utf8'));
  if(!valid('thread\n'+JSON.stringify(value),mac)||!validRoute(value))return null;
  return value;
 }catch{return null;}
}
function saveRoute(value){
 routeBlocked=true;
 const mac=sig('thread\n'+JSON.stringify(value));
 writeFileSync(saved+'.tmp',JSON.stringify({value,mac}),{mode:0o600});
 renameSync(saved+'.tmp',saved);
 routeBlocked=false;
}
export async function transmitCompletion(m,relay,save){
 // Invalidate the old project on disk before a new result is visible in QQ.
 // A crash or failed commit must leave no project available for replies.
 try{save(null);}catch{return {ok:false,code:'SAVE_FAILED'};}
 const r=await relay(m);
 if(r.ok&&m.route){
   try{save(m.route);}catch{return {...r,routeError:'SAVE_FAILED'};}
 }
 return r;
}
export const status=()=>({lastSend:latest,pending,hasThread:!!route()});
export function validate(m){
  return m && Object.keys(m).every(k=>['id','status','format','content','dryRun','source','route'].includes(k)) &&
   typeof m.id==='string' && /^[a-f0-9]{32}$/.test(m.id) &&
   ['completed','failed','interrupted'].includes(m.status) &&
   ['text','markdown'].includes(m.format) && ['hook','manual','test'].includes(m.source) &&
   (m.dryRun===undefined||typeof m.dryRun==='boolean') &&
   (m.route===undefined||m.source==='hook'&&validRoute(m.route)&&turnKey(m.route.threadId,m.route.turnId)===m.id)&&
   typeof m.content==='string' && !!m.content.trim() && m.content.length<=8388608 &&
   (m.source==='hook'||!/[\x00-\x08\x0b\x0c\x0e-\x1f]|(?:api[_-]?key|app[_-]?secret|access[_-]?token|password|authorization|密码|密钥)\s*[:=：]|Bearer\s+\S+|-----BEGIN [A-Z ]*PRIVATE KEY|(?:sk-|gh[pousr]_)[a-z0-9_-]{10,}/i.test(m.content));
}
async function permit(){
 while(true){
  if(existsSync(disabled))throw Error('disabled');
  while(times.length&&Date.now()-times[0]>60100)times.shift();
  if(times.length<16){times.push(Date.now());return;}
  await sleep(Math.min(1000,Math.max(50,60200+times[0]-Date.now())));
 }
}
async function transmit(m){
 const content=sanitize(await redactKnown(m.content)).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'');
 const parts=splitText(content,1350);
 if(!parts.length)return {ok:false,code:'EMPTY'};
 let result;
 for(let i=0;i<parts.length;++i){
    await permit();
    const prefix=parts.length===1?'':'【'+(i+1)+'/'+parts.length+'】\n';
    result=await send({format:m.format,content:prefix+parts[i],source:m.source});
    if(!result.ok)return {...result,parts:parts.length,delivered:i};
    if(i+1<parts.length)await sleep(350);
 }
 return {...result,parts:parts.length,delivered:parts.length};
}
function enqueue(job){
 ++pending;
 const next=queue.then(job).finally(()=>{--pending;});
 queue=next.catch(()=>{});
 return next;
}
export function notice(content){
 return enqueue(()=>transmit({content,format:'text',source:'hook'})).catch(()=>({ok:false,code:'NOTICE_FAILED'}));
}
export function deliver(m){
 const meta={source:m.source,id:m.id,status:m.status,format:m.format};
 if(!validate(m))return Promise.resolve({ok:false,code:'INVALID_OR_SENSITIVE'});
 if(m.dryRun){
   const r={ok:true,code:'DRY_RUN_NO_SEND'};
   log({kind:'check',...meta,...r});return Promise.resolve(r);
 }
 for(const [key,item] of sent)if(Date.now()-item.time>day)sent.delete(key);
 const prev=sent.get(m.id);
 if(prev)return prev.result.then(r=>({...r,duplicate:true}));
 if(pending>=32)return Promise.resolve({ok:false,code:'LOCAL_RATE_LIMIT'});
 const result=enqueue(async()=>{
   let r;
   try{
     // Every terminal hook replaces the reply target, including failures and
     // interrupts. A notification without a valid route must retire the old one.
     r=m.source==='hook'
       ?await transmitCompletion(m,transmit,saveRoute):await transmit(m);
   }catch{r={ok:false,code:'BRIDGE_ERROR'};}
   if(r.routeError||r.code==='SAVE_FAILED'){
     log({kind:'route',code:'SAVE_FAILED'});
     void notice('【Codex】无法保存接续会话，已暂停接收新任务。请检查本机存储和权限，在桌面完成一轮任务后再试。');
   }
   latest={at:new Date().toISOString(),...r};
   log({kind:'send',...meta,...r});
   return r;
 });
 sent.set(m.id,{time:Date.now(),result});
 return result;
}

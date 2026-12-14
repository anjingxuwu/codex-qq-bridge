import { existsSync,readFileSync,writeFileSync,renameSync } from 'node:fs';
import { join } from 'node:path';
import { disabled,root,log,sig,settings } from './common.mjs';
import { notification } from './result.mjs';
import { notice,deliver,route } from './delivery.mjs';
import { runTask } from './codex.mjs';
import { location } from '../hooks/format.mjs';

export function allowed(m,peer,now=Date.now()){
 if(!m||!peer||m.kind!=='c2c'||m.rawEventType!=='C2C_MESSAGE_CREATE'||m.senderId!==peer||
    typeof m.messageId!=='string'||!m.messageId||m.messageId.length>512)return false;
 const ms=Date.parse(m.timestamp);
 return Number.isFinite(ms)&&now-ms<5*60000&&ms-now<60000;
}
const receipts=join(root,'config','received.json');
function claim(id){
 const hash=sig('qq-inbound\n'+id);
 const rows=existsSync(receipts)?JSON.parse(readFileSync(receipts,'utf8')):[];
 const current=rows.filter(e=>e.at>Date.now()-86400000);
 if(current.some(e=>e.key===hash))return false;
 current.push({at:Date.now(),key:hash});
 writeFileSync(receipts+'.tmp',JSON.stringify(current.slice(-1000)),{mode:0o600});
 renameSync(receipts+'.tmp',receipts);
 return true;
}
const reasons={
 THREAD_BUSY:'原会话正在运行，请等它完成后重发。',
 WRONG_THREAD:'无法核对原会话或目录，未提交任务。请在桌面检查原会话。',
 STALE:'接续目标已变化，未提交任务。请用 /状态 核对最新通知对应的项目。',
 WORKSPACE:'此目录不适合远程运行，请在普通项目完成一轮任务。',
 SANDBOX:'无法确认本次任务的沙箱限制，请在桌面处理。',
 CANCELLED:'本次任务已取消。', CODEX_PATH:'无法定位 Codex，请检查桌面安装。'
};
let job=null,closing=false;
const pending=[];
export const state=()=>({active:!!job,waiting:pending.length});
export async function shutdown(){
 closing=true;
 pending.length=0;
 if(job){job.interrupted=true;await job.cancel?.();}
}
async function drain(){
 if(job||!pending.length||closing)return;
 const {target,text}=pending.shift();
 job={};
 try{
  const current=route();
  if(!current||current.threadId!==target.threadId||current.cwd!==target.cwd)throw Error('STALE');
  const result=await runTask(current,text,job);
  if(closing||existsSync(disabled))return;
  if(result.desktopQueue){
    if(result.waiting)await notice('任务仍在 Codex 桌面队列中，请稍候或在桌面检查。');
    return;
  }
  const sent=await deliver(notification(result,settings.format));
  log({kind:'inbox',code:sent.code,ok:sent.ok});
  if(!sent.ok)await notice('Codex 已结束，但完整结果发送失败。请在电脑查看任务和通知日志。');
 }catch(e){
  const reason=Object.hasOwn(reasons,e.message)?e.message:'RUN_FAILED';
  log({kind:'inbox',code:reason});
  if(!closing)await notice('【Codex】'+(reasons[reason]??'未能完成这条任务，请在桌面检查原会话。没有切换到其他项目。'));
 }finally{job=null;void drain();}
}
export async function receive(m,peer){
 if(closing||existsSync(disabled)||!allowed(m,peer)||!claim(m.messageId))return;
 const text=typeof m.content==='string'?m.content.trim():'';
 const current=route();
 const label=current?location(current.cwd)[0]:'暂无会话';
 if(text==='/状态')return notice('【Codex】'+label+' · QQ 桥接在线 · 本地排队 '+pending.length+'。已交给桌面的任务请以桌面状态为准。');
 if(text==='/停止'){
   pending.length=0;
   if(!job||job.desktop)return notice('桥接等待队列已清空。已交给 Codex 桌面的任务需在桌面停止。');
   job.interrupted=true;
   await job.cancel?.();
   return notice('已请求中断当前 QQ 任务并清空等待队列。');
 }
 if(!current)return notice('当前没有可安全接续的会话，未提交任务。请等任务通知发送完整后用 /状态 核对项目。');
 if(!text||m.attachments?.length)return notice('当前只接收纯文字任务，请用文字重新发送。');
 if(text.length>32000)return notice('消息过长，请分成较短的任务。');
 if(pending.length>=5)return notice('等待任务已满，请稍后重发。');
 const waiting=!!job;
 pending.push({text,target:current});
 log({kind:'inbox',code:'TASK_RECEIVED',waiting});
 void notice('【Codex】'+label+' · '+(waiting?'任务已排队':'已收到任务，正在接续原会话。'));
 void drain();
}

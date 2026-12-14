import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { copyFileSync,mkdirSync,mkdtempSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Exercise the real notification -> delivery -> signed route -> inbox path.
// No QQ SDK, local profile, service or Codex process is used.
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'qq-routing-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const d of ['config','logs','bridge','hooks'])mkdirSync(join(dir,d));
 writeFileSync(join(dir,'config/local.key'),randomBytes(32));
 writeFileSync(join(dir,'config/settings.json'),JSON.stringify({port:12345,format:'text'}));
 const base=join(import.meta.dirname,'..');
 for(const f of ['bridge/common','bridge/delivery','bridge/result','bridge/fulltext','bridge/inbox','hooks/format']){
   copyFileSync(join(base,f+'.mjs'),join(dir,f+'.mjs'));
 }
 writeFileSync(join(dir,'bridge/qq.mjs'),[
   'export const redactKnown=s=>s, responses=[];',
   'export async function send(){return responses.shift()?.()??{ok:true,code:"QQ_ACCEPTED"};}'
 ].join('\n'));
 writeFileSync(join(dir,'bridge/codex.mjs'),[
   'export const tasks=[];',
   'export async function runTask(route,text){tasks.push({route,text});return {desktopQueue:true};}'
 ].join('\n'));
 const load=f=>import(pathToFileURL(join(dir,'bridge',f+'.mjs')).href);
 const {notification}=await load('result');
 const {deliver,route,validate}=await load('delivery');
 const {receive}=await load('inbox');
 const reply=(content='继续')=>receive({kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',
   senderId:'self',messageId:randomUUID(),timestamp:new Date().toISOString(),content},'self');
 return {notification,deliver,route,validate,reply,...await load('qq'),...await load('codex')};
}
const turn=(project,more={})=>({hook_event_name:'Stop',session_id:randomUUID(),
 turn_id:randomUUID(),cwd:'D:\\projects\\'+project,...more});

test('算术完成 → 另一个任务失败 → 继续只提交到失败的会话',async t=>{
 const {notification,deliver,route,reply,tasks}=await fixture(t);
 const old=notification(turn('math',{last_assistant_message:'2+2=4'}));
 const failed=turn('work',{status:'failed',error:'timeout'});
 assert.ok((await deliver(old)).ok);
 assert.ok((await deliver(notification(failed))).ok);
 assert.ok((await deliver(old)).duplicate);
 await reply();
 const expected={threadId:failed.session_id,turnId:failed.turn_id,cwd:failed.cwd};
 assert.deepEqual(tasks,[{route:expected,text:'继续'}]);
 assert.deepEqual(route(),expected);
});

test('所有主会话终态都要验证会话和轮次',async t=>{
 const {notification,deliver,route,validate}=await fixture(t);
 for(const more of [{status:'failed'},{error:'timeout'},{last_assistant_message:'任务失败。'},
                    {hook_event_name:'Interrupt'},{status:'cancelled'},{}]){
   const input=turn('demo',more);
   const m=notification(input);
   assert.equal(m.route?.turnId,input.turn_id);
   assert.ok(validate(m));
   assert.ok(!validate({...m,route:{...m.route,threadId:randomUUID()}}));
   assert.ok(!validate({...m,route:{...m.route,turnId:randomUUID()}}));
   assert.ok((await deliver(m)).ok);
   assert.deepEqual(route(),m.route);
 }
});

test('测试、手工与预检消息不改变失败会话的接续目标',async t=>{
 const {notification,deliver,route,validate}=await fixture(t);
 const m=notification(turn('work',{status:'failed'}));
 await deliver(m);
 for(const more of [{status:'failed'},{hook_event_name:'Interrupt'},{}]){
   for(const source of ['manual','test']){
     const other=notification(turn('other',more));
     assert.ok(!validate({...other,source}));
     assert.ok((await deliver({...other,source,route:undefined})).ok);
     assert.deepEqual(route(),m.route);
   }
   assert.ok((await deliver({...notification(turn('other',more)),dryRun:true})).ok);
   assert.deepEqual(route(),m.route);
 }
});

test('失败通知缺失可用目录、送达不全或发送中，均不回退到旧任务',{timeout:8000},async t=>{
 const {notification,deliver,route,reply,tasks,responses}=await fixture(t);
 for(const more of [{cwd:''},{cwd:'D:\\'},{turn_id:'invalid'}]){
   await deliver(notification(turn('math')));
   const invalid=notification(turn('work',{status:'failed',...more}));
   assert.ok(!invalid.route);
   assert.ok((await deliver(invalid)).ok);
   assert.equal(route(),null);
   await reply();
 }
 await deliver(notification(turn('math')));
 const failed=notification(turn('work',{status:'failed',last_assistant_message:'x'.repeat(1800)}));
 const started=Promise.withResolvers(),first=Promise.withResolvers();
 responses.push(()=>{started.resolve();return first.promise;},()=>({ok:false,code:'SEND_FAILED'}));
 const sending=deliver(failed);
 await started.promise;
 assert.equal(route(),null);
 const earlyReply=reply();
 first.resolve({ok:true,code:'QQ_ACCEPTED'});
 assert.equal((await sending).delivered,1);
 await earlyReply;
 assert.equal(route(),null);
 await reply();
 assert.deepEqual(tasks,[]);
});

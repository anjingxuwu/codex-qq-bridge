import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowed} from './inbox.mjs';
import {validate,transmitCompletion} from './delivery.mjs';
import {notification} from './result.mjs';
import {checkThread,checkTurn,approvalReply,submitToDesktop} from './codex.mjs';
const m={kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',senderId:'self',messageId:'example',
  content:'请继续修改',timestamp:new Date().toISOString()};
const input={hook_event_name:'Stop',cwd:'D:\\workspace\\test',model:'codex-test',
  session_id:'12345678-1111-4321-bbaa-0123456789ef',turn_id:'a7654321-2222-4321-bbaa-0123456789ef',
  last_assistant_message:'段落\n'.repeat(3000)+'最后一行，演示 API_KEY=sk-fake-xxxxxxxxxxxxx',prompt:'不应转发的原始问题'};
test('私聊验证、来源及消息过期',()=>{
 assert(allowed(m,'self'));
 assert(!allowed(m,'other'));
 for(const entry of [{kind:'group'},{rawEventType:'DIRECT_MESSAGE_CREATE'},{messageId:''},{timestamp:'2000-01-01'}])
   assert(!allowed({...m,...entry},'self'));
});
test('已有桌面会话只入队一次，QQ 字符串保留为普通文本',async()=>{
 const calls=[];
 const text='请在原项目检查 "路径" & $(test) 变量';
 const result=await submitToDesktop(async(method,args)=>{
   calls.push(method);assert.equal(args.threadId,input.session_id);
   if(method==='thread/queue/add'){
      assert.equal(args.input[0].text,text);return {queuedSubmission:{id:'example'}};
   }
   return {data:[],nextCursor:null};
 },input.session_id,text,{},()=>{});
 assert(result.desktopQueue);
 assert.deepEqual(calls,['thread/queue/add','thread/queue/list']);
});
test('完整最终答复保留末尾，排除原始问题及敏感内容',()=>{
 const n=notification(input);
 assert(validate(n));assert(n.content.includes('最后一行'));assert(!/不应转发|sk-fake/.test(n.content));
 assert(!validate({...n,route:{...n.route,turnId:input.session_id}}));
 assert(!notification({...input,agent_id:'sub'}));
 assert(!notification({...input,hook_event_name:'SubagentStop'}));
});
test('新结果可见前清除旧项目，保存失败或部分发送时保持停用',async()=>{
 const n=notification(input);
 let active='old';
 const save=value=>{active=value;};
 const relay=async()=>{assert.equal(active,null);return {ok:true,code:'QQ_ACCEPTED'};};
 const failed=await transmitCompletion(n,relay,value=>{
   if(value)throw Error('write failed');
   save(value);
 });
 assert.equal(failed.routeError,'SAVE_FAILED');
 assert.equal(failed.ok,true);
 assert.equal(active,null);
 assert.equal((await transmitCompletion(n,async()=>assert.fail('未清除旧项目时不能发送'),()=>{throw Error();})).code,'SAVE_FAILED');
 await transmitCompletion(n,relay,save);
 assert.deepEqual(active,n.route);
 await transmitCompletion(n,async()=>({ok:false,delivered:1}),save);
 assert.equal(active,null);
});
test('不会转入其他工作目录、子线程或活动轮次，额外权限默认拒绝',()=>{
 const r=notification(input).route;
 const t={id:r.threadId,cwd:r.cwd};
 checkThread(t,r);
 for(const v of [{parentThreadId:'abc'},{status:{type:'active'}},{cwd:'C:\\other'},{id:'not-this-thread'},{ephemeral:true}])
    assert.throws(()=>checkThread({...t,...v},r));
 assert.throws(()=>checkTurn({status:'inProgress'},r),/THREAD_BUSY/);
 for(const status of ['completed','failed','interrupted']){
    checkTurn({id:r.turnId,status},r);
    assert.throws(()=>checkTurn({id:input.session_id,status},r),/STALE/);
 }
 assert.equal(approvalReply('item/commandExecution/requestApproval').decision,'decline');
 assert.equal(approvalReply('item/fileChange/requestApproval').decision,'decline');
 assert.deepEqual(approvalReply('item/permissions/requestApproval').permissions,{});
});

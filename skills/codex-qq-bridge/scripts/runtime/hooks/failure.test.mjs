import test from 'node:test';
import assert from 'node:assert/strict';
import { terminal } from './failure.mjs';
const row=(type,turn_id,error)=>JSON.stringify({type:'event_msg',payload:{type,turn_id,error}});
test('仅同一轮的终态错误触发失败',()=>{
  assert.equal(terminal(row('task_complete','X',{message:'x'}),'X'),'failed');
  assert.equal(terminal(row('turn_complete','X',null),'X'),'other');
  assert.equal(terminal(row('task_complete','Y',{}),'X'),null);
  assert.equal(terminal(row('error','X',{}),'X'),null);
  assert.equal(terminal(row('turn_aborted','X',{}),'X'),'other');
  assert.equal(terminal(row('error','X',{})+'\n'+row('task_complete','X',null),'X'),'other');
});

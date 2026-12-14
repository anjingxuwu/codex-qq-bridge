import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolveRecipient } from './recipient.mjs';
const pin=createHash('sha256').update(JSON.stringify(['123','testPeer01'])).digest('hex');
const cfg={appId:'123',access:{c2cMode:'open',c2cAllow:['oldPeer01']}};
const others={'qqbot:456:c2c:oldPeer01':'a','qqbot:123:group:testPeer01':'b','qqbot:123:c2c:otherPeer':'c'};
const sessions={...others,'qqbot:123:c2c:testPeer01':'d','qqbot:123:c2c:anotherPeer':'e'};
test('开放私聊只选已确认的机器人与收件人',()=>{
  assert.equal(resolveRecipient(cfg,sessions,pin),'testPeer01');
  assert.equal(resolveRecipient(cfg,others,pin),null);
  assert.equal(resolveRecipient({...cfg,appId:'456'},sessions,pin),null);
  assert.equal(resolveRecipient(cfg,sessions,'bad'),null);
});
test('禁用私聊或白名单排除时不发送',()=>{
  const run=(c2cMode,c2cAllow)=>resolveRecipient({...cfg,access:{c2cMode,c2cAllow}},sessions,pin);
  assert.equal(run('disabled',['testPeer01']),null);
  assert.equal(run('allowlist',['otherPeer']),null);
  assert.equal(run('allowlist',['testPeer01']),'testPeer01');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { formatEvent, location } from './format.mjs';

const stop = { hook_event_name: 'Stop', cwd: 'C:\\Users\\测试用户\\工程\\demo', model: 'codex-test' };

test('主线程结束，工作目录隐藏用户名，使用北京时间', () => {
  const {status, content} = formatEvent({ ...stop, last_assistant_message: '2+2=4' });
  assert.equal(status, 'completed');
  assert.match(content, /^【Codex 任务完成】\n\n项目：demo\n模型：codex-test\n任务摘要：算术验证\n执行结果：2\+2=4\n工作目录：%USERPROFILE%\\工程\\demo\n完成时间：\d{4}-\d\d-\d\d \d\d:\d\d:\d\d（北京时间）$/);
});

test('项目名也隐藏用户目录、敏感目录和其下级目录', () => {
  assert.equal(location('C:\\Users\\测试用户')[0], '%USERPROFILE%');
  assert.equal(location('D:\\token-示例')[0], '[隐藏]');
  assert.equal(location('D:\\密钥\\demo')[0], '[隐藏]');
  assert.equal(location(stop.cwd)[0], 'demo');
});

test('不转发自由文本、密钥、链接与对话内容', () => {
  const hidden = 'sk-test-dummy';
  const {content} = formatEvent({ ...stop, model: hidden, cwd: 'D:\\client\\' + hidden,
    prompt: '对话样例', last_assistant_message: '已修复 https://example.com/api?token=xyz\nAppSecret: ' + hidden });
  assert.match(content, /任务摘要：问题修复/);
  assert.doesNotMatch(content, /dummy|example|https|xyz|AppSecret|对话样例/);
});

test('显式终态失败只返回错误类别', () => {
  const {status, content} = formatEvent({ ...stop, status: 'failed', error: '429 rate limit user=example' });
  assert.equal(status, 'failed');
  assert.match(content, /【Codex 任务失败】\n\n项目：demo\n错误摘要：请求受限或额度不足\n工作目录：/);
  assert.doesNotMatch(content, /429|example/);
  assert.equal(formatEvent({ ...stop, last_assistant_message: '任务失败。请求超时' }).status, 'failed');
});

test('处理失败后恢复成功，不能误报', () => {
  const {status, content} = formatEvent({ ...stop, last_assistant_message: '构建最初失败，已修复。测试通过。' });
  assert.equal(status, 'completed');
  assert.match(content, /验证通过/);
});

test('只接受主线程 Stop 与 Interrupt', () => {
  for (const event of [null, {}, { hook_event_name: 'SubagentStop' }, { ...stop, agent_id: 'child' },
    { ...stop, agent_type: 'worker' }, { ...stop, hook_event_name: 'PostModelRequest', status: 'failed' }]) {
    assert.equal(formatEvent(event), null);
  }
  const result = formatEvent({ ...stop, hook_event_name: 'Interrupt', last_assistant_message: 'abc' });
  assert.equal(result.status, 'interrupted');
  assert.match(result.content, /【Codex 任务中断】/);
  assert.doesNotMatch(result.content, /abc/);
});

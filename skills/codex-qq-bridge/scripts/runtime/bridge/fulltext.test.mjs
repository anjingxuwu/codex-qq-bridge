import test from 'node:test';
import assert from 'node:assert/strict';
import {sanitize,splitText} from './fulltext.mjs';

test('保留正常回答、代码、链接、换行及末尾空白',()=>{
  const source=['# 已完成 🛠️', '', '```js', 'const apiKey = process.env.API_KEY;',
    'const n = 5 + 7;','```','[查看文档](https://example.org/docs?q=abc&lang=zh#start)','  '].join('\r\n');
  assert.equal(sanitize(source),source);
  assert.deepEqual(splitText(''),[]);
  assert.equal(sanitize(undefined),'');
});
test('过滤名称相邻、Markdown、JSON 和命令行中的凭据',()=>{
  for(const s of [
    '**AppSecret**DUMMY123fake**image**', '**AppSecret:** `DUMMY123fake`',
    'OPENAI_API_KEY=DUMMY123fake', 'accessToken: DUMMY123fake',
    '{"client_secret":"DUMMY123fake"}','{"password":"hello DUMMY123fake!"}',
    'tool --password DUMMY123fake', '密码：DUMMY123fake。', '密钥是DUMMY123fake',
    'Cookie: alpha=1; sid=DUMMY123fake; role=demo','Set-Cookie: name=DUMMY123fake; HttpOnly',
    'authorization: Bearer DUMMY123fake', 'Authorization: Basic DUMMY123fake',
    'Bearer DUMMY123fake', 'sk-proj-DUMMY123fake0123456789', 'ghp_DUMMY123fake0123456789',
    'https://abc:DUMMY123fake@example.org/path?a=1', 'https://example.org/?api_key=DUMMY123fake&b=2',
    '-----BEGIN RSA PRIVATE KEY-----\nDUMMY123fake\n-----END RSA PRIVATE KEY-----',
    '-----BEGIN OPENSSH PRIVATE KEY-----\nDUMMY123fake',
    'C:\\Users\\DUMMY123fake\\项目', 'C:/Users/DUMMY123fake/demo', '/mnt/c/Users/DUMMY123fake/project'
  ]) {
    const redacted=sanitize(s);
    assert.doesNotMatch(redacted,/DUMMY123fake/);
    assert.equal(sanitize(redacted),redacted);
  }
  assert.equal(sanitize('{"password":"a b c","ok":true}'),'{"password":"[已隐藏]","ok":true}');
  assert.equal(sanitize('C:\\Users\\User Name\\demo'),'%USERPROFILE%\\demo');
});
test('先脱敏再分段，跨边界的凭据不泄漏',()=>{
  const src='中'.repeat(1438)+'\nAppSecret: DUMMY123fake1234567890\n继续';
  const parts=splitText(sanitize(src));
  assert.equal(parts.join(''),sanitize(src));
  assert.doesNotMatch(parts.join(''),/DUMMY|123fake|4567890/);
  assert.equal(parts.length,2);
});
test('多段内容不截断，按行拆分且保留复合表情及组合字符',()=>{
  const line='任务进度 👩🏽‍💻 🇨🇳 e\u0301\r\n';
  const src=line.repeat(300)+'z'.repeat(10003)+'\n 👨‍👩‍👦‍👦  ';
  for(const n of [16,32,1439,1450]){
    const parts=splitText(src,n);
    assert.equal(parts.join(''),src);
    assert(parts.every(p=>p.length>0&&p.length<=n&&p.isWellFormed()));
    const boundaries=new Set([...new Intl.Segmenter().segment(src)].map(s=>s.index));
    let offset=0;
    for(const p of parts){assert(boundaries.has(offset));offset+=p.length;}
  }
  assert.deepEqual(splitText('12345\n67890',8),['12345\n','67890']);
  const giant='头a'+'\u0301'.repeat(6000)+'尾';
  assert.equal(splitText(giant).join(''),giant);
  assert(splitText(giant).every(s=>s.length<=1450));
});

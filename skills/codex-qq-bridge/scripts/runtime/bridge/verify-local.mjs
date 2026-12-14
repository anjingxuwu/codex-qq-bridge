import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { request, host, port, sig } from './common.mjs';

const base='http://'+host+':'+port;
const data={source:'test',id:randomBytes(16).toString('hex'),status:'failed',format:'text',content:'本地验证',dryRun:true};
assert.equal((await request('/health')).binding,'BINDING_MATCHED');
for(const status of ['completed','failed','interrupted']){
  for(const format of ['markdown','text']){
    assert.equal((await request('/notify',{...data,status,format})).code,'DRY_RUN_NO_SEND');
  }
}
assert.equal((await request('/notify',{...data,target:'test'})).code,'INVALID_OR_SENSITIVE');
assert.equal((await request('/notify',{...data,content:'API_KEY=dummy'})).code,'INVALID_OR_SENSITIVE');
const body=JSON.stringify(data);
const nonce=Date.now()+'.'+randomBytes(16).toString('hex');
const headers={'content-type':'application/json','x-notify-nonce':nonce,
  'x-notify-signature':sig('POST\n/notify\n'+nonce+'\n'+body)};
const post=async(h)=>{const res=await fetch(base+'/notify',{method:'POST',headers:h,body});await res.text();return res.status;};
assert.equal(await post({...headers,'x-notify-signature':'0'.repeat(64)}),403);
assert.equal(await post({...headers,origin:'https://example.org'}),403);
assert.equal(await post(headers),200);
assert.equal(await post(headers),403);
console.log('PASS local only: binding, 3 states x 2 formats, privacy, recipient lock, auth, origin, replay');

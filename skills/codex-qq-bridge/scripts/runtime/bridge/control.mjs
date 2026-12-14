import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync, unlinkSync } from 'node:fs';
import { request, ensureService, disabled } from './common.mjs';

async function main(cmd,format='text'){
  if(cmd==='stop'){
    writeFileSync(disabled,'Notifications paused.\n');
    try{return await request('/stop',{},9000);}
    catch(e){if(e.code==='ECONNREFUSED')return {ok:true,code:'ALREADY_STOPPED'};throw e;}
  }
  if(cmd==='start'){
    if(existsSync(disabled))unlinkSync(disabled);
    await ensureService();
  }
  if(existsSync(disabled))return {ok:false,code:'DISABLED'};
  if(cmd==='status'||cmd==='start')return request('/health',{},8000);
  if(!['check','test','send'].includes(cmd))return {ok:false,code:'USE_start_status_stop_check_test_send'};
  if(cmd!=='check')await ensureService();
  if(cmd==='send'){
    process.stdin.setEncoding('utf8');
    let text='';
    for await(const chunk of process.stdin){text+=chunk;if(text.length>8000)throw Error('size');}
    const {status,format,content}=JSON.parse(text.replace(/^\uFEFF/,''));
    return request('/notify',{id:randomBytes(16).toString('hex'),status,format,content,source:'manual'});
  }
  return request('/notify',{id:randomBytes(16).toString('hex'),status:'completed',format,
    content:(format==='markdown'?'**Codex**':'Codex')+' QQ 通知桥接测试（腾讯官方主动私聊）',
    dryRun:cmd==='check',source:'test'});
}
try{
  const result=await main(...process.argv.slice(2));
  console.log(JSON.stringify(result));
  if(!result.ok)process.exitCode=1;
}catch(e){console.log(JSON.stringify({ok:false,code:e.code==='ECONNREFUSED'?'NOT_RUNNING':'LOCAL_ERROR'}));process.exitCode=1;}

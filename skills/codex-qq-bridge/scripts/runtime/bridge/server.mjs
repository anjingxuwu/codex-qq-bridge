import http from 'node:http';
import {existsSync} from 'node:fs';
import {host,port,valid,sig,disabled,log} from './common.mjs';
import {verify} from './qq.mjs';
import {deliver,validate,status} from './delivery.mjs';
import {startGateway,stopGateway,gatewayStatus} from './gateway.mjs';

const nonces=new Map();
const reject=code=>({ok:false,code});
async function close(){
  await stopGateway();
  server.close(()=>log({kind:'service',code:'STOPPED'}));
}
async function handle(req,res){
  const path=req.url;
  const nonce=req.headers['x-notify-nonce'];
  const deny=()=>{res.writeHead(403,{'Connection':'close'});res.end();};
  if(req.socket.remoteAddress!==host || req.headers.host!==host+':'+port || req.headers.origin ||
    req.method!=='POST'||!['/ping','/health','/stop','/notify'].includes(path)||
    req.headers['content-type']!=='application/json'||!Number.isInteger(Number(req.headers['content-length']))||
    Number(req.headers['content-length'])>33554432 || typeof nonce!=='string' ||
    !/^\d{13}\.[a-f0-9]{32}$/.test(nonce)||Math.abs(Date.now()-Number(nonce.slice(0,13)))>30000)return deny();
  let raw='';
  req.setEncoding('utf8');
  for await (const c of req)raw+=c;
  for(const [key,at] of nonces)if(Date.now()-at>65000)nonces.delete(key);
  if(nonces.has(nonce)||!valid('POST\n'+path+'\n'+nonce+'\n'+raw,req.headers['x-notify-signature']))return deny();
  nonces.set(nonce,Date.now());
  function reply(code,data){
    const text=JSON.stringify(data);
    if(res.destroyed)return;
    res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store',
      'X-Notify-Signature':sig('response\n'+nonce+'\n'+text)});
    res.end(text);
  }
  if(path==='/stop'){
    await close();
    reply(200,{ok:true,code:'STOPPED'});
    return;
  }
  if(existsSync(disabled))return reply(503,reject('DISABLED'));
  if(path==='/ping')return reply(200,{ok:true,code:'PONG'});
  if(path==='/health'){
    return reply(200,{ok:true,code:'RUNNING',binding:(await verify()).code,...status(),...gatewayStatus()});
  }
  let m;
  try{m=JSON.parse(raw);}catch{}
  if(!validate(m))return reply(400,reject('INVALID_OR_SENSITIVE'));
  const result=deliver(m);
  let timer;
  try{
    const out=await Promise.race([result,new Promise(resolve=>{
      timer=setTimeout(()=>resolve({ok:false,code:'PENDING'}),35000);
    })]);
    reply(out.ok?200:out.code==='PENDING'?202:502,out);
  }finally{clearTimeout(timer);}
}
const server=http.createServer({maxHeaderSize:4096,requestTimeout:5000,headersTimeout:4000},(req,res)=>{
  handle(req,res).catch(()=>res.destroy());
});
server.maxConnections=24;
server.setTimeout(50000);
server.on('error',e=>{if(e.code!=='EADDRINUSE')log({kind:'service',code:'LISTEN_FAILED'});process.exitCode=1;});
if(!existsSync(disabled))server.listen({host,port,exclusive:true},()=>{log({kind:'service',code:'STARTED'});startGateway();});

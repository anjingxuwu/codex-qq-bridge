import { appendFileSync, existsSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import http from 'node:http';

export const root = resolve(import.meta.dirname, '..');
export const settings = JSON.parse(readFileSync(join(root,'config','settings.json'),'utf8'));
export const disabled = join(root,'config','disabled');
export const logfile = join(root,'logs','events.jsonl');
export const host = '127.0.0.1';
export const port = settings.port;
const key = readFileSync(join(root,'config','local.key'));
if (key.length !== 32 || !Number.isInteger(port) || port < 1024 || port > 65535) throw Error('invalid config');
export const sig = data => createHmac('sha256', key).update(data).digest('hex');
export function valid(data, mac) {
  return typeof mac==='string' && /^[a-f0-9]{64}$/.test(mac) &&
    timingSafeEqual(Buffer.from(sig(data)),Buffer.from(mac));
}

export function log(fields) {
  // Only pass predefined status fields, never payloads, credentials or exception objects.
  try {
    if (existsSync(logfile) && statSync(logfile).size > 2*1024*1024) renameSync(logfile, logfile+'.1');
    appendFileSync(logfile, JSON.stringify({at:new Date().toISOString(),...fields})+'\n');
  } catch {}
}

export function request(path, input={}, timeout=46000) {
  const body=JSON.stringify(input);
  const nonce=Date.now()+'.'+randomBytes(16).toString('hex');
  const mac=sig('POST\n'+path+'\n'+nonce+'\n'+body);
  return new Promise((resolve,reject) => {
    const req=http.request({host, port, method:'POST', path, agent:false, signal:AbortSignal.timeout(timeout),
      headers:{'content-type':'application/json','content-length':Buffer.byteLength(body),
        'x-notify-nonce':nonce, 'x-notify-signature':mac}},
    res=>{
      let data='';
      res.setEncoding('utf8');
      res.on('data',c=>{data+=c;if(data.length>4096)res.destroy(Error('oversize'));});
      res.on('error',reject);
      res.on('end',()=>{
        if(!valid('response\n'+nonce+'\n'+data,res.headers['x-notify-signature']))return reject(Error('unverified'));
        try{resolve(JSON.parse(data));}catch{reject(Error('invalid response'));}
      });
    });
    req.on('error',reject);
    req.end(body);
  });
}
export async function ensureService(){
  if(existsSync(disabled))throw Error('disabled');
  try {if((await request('/ping',{},900)).ok)return;}catch(e){
    if(e.code!=='ECONNREFUSED') throw e;
  }
  // An unrelated process listening on the port cannot authenticate /ping.
  const env={};
  for(const name of ['SystemRoot','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP','HOMEDRIVE','HOMEPATH','SystemDrive','USERNAME','USERDOMAIN','WINDIR','ProgramData','ProgramFiles','ProgramFiles(x86)','ProgramW6432','PROCESSOR_ARCHITECTURE','COMSPEC','PATHEXT','PATH','ALLUSERSPROFILE','PUBLIC'])
    if(process.env[name])env[name]=process.env[name];
  const proc=spawn(process.execPath,[join(root,'bridge','server.mjs')],{cwd:root,env,detached:true,windowsHide:true,stdio:'ignore'});
  let failed=false;
  proc.on('error',()=>{failed=true;});
  proc.unref();
  for(let i=0; i<22 && !failed; ++i){
    await sleep(75);
    try {if((await request('/ping',{},900)).ok)return;}catch(e){if(e.code!=='ECONNREFUSED') throw e;}
  }
  throw Error('service unavailable');
}

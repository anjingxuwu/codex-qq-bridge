import { homedir } from 'node:os';
import { basename, join, sep } from 'node:path';
import { open,realpath } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

// A failed model attempt can be retried. Only a final failure for this turn counts.
export function terminal(tail,id){
  for(const line of tail.split('\n').reverse()){
    if(!line.includes('"event_msg"')||!/(?:task_complete|turn_complete|turn_aborted|turn_failed)/.test(line))continue;
    let row;
    try{row=JSON.parse(line);}catch{continue;}
    const p=row.payload;
    if(row.type!=='event_msg'||p?.turn_id!==id)continue;
    if(p.type==='turn_aborted')return 'other';
    if(p.type==='turn_failed')return 'failed';
    if(p.type==='task_complete'||p.type==='turn_complete'){
      return p.error!=null||p.status==='failed'?'failed':'other';
    }
  }
  return null;
}
export async function confirmFailure(input){
  const {session_id:s,turn_id:t,transcript_path:file}=input;
  if(typeof file!=='string'||!/^[a-f0-9-]{36}$/i.test(s)||!/^[a-f0-9-]{36}$/i.test(t))return false;
  try{
    const root=await realpath(join(homedir(),'.codex','sessions'));
    const path=await realpath(file);
    if(!path.startsWith(root+sep)||!basename(path).endsWith('-'+s+'.jsonl'))return false;
    let prior=-1;
    for(const ms of [100,250,500,1000,2000,3000,5000]){
      await sleep(ms);
      const f=await open(path,'r');
      try{
        const {size}=await f.stat();
        if(size===prior)continue;
        prior=size;
        const buf=Buffer.alloc(Math.min(size,262144));
        await f.read(buf,0,buf.length,size-buf.length);
        const end=terminal(buf.toString('utf8'),t);
        if(end)return end==='failed';
      }finally{await f.close();}
    }
  }catch{}
  return false;
}

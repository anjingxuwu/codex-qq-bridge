import {createHash} from 'node:crypto';
import {win32 as path} from 'node:path';
import {formatEvent} from '../hooks/format.mjs';
import {sanitize} from './fulltext.mjs';

export const turnKey=(threadId,turnId)=>createHash('sha256').update(JSON.stringify([threadId,turnId])).digest('hex').slice(0,32);
export const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s);
export function validRoute(r){
 return !!r&&uuid(r.threadId)&&uuid(r.turnId)&&typeof r.cwd==='string'&&/^[a-z]:\\/i.test(r.cwd)&&
   !/[\x00-\x1f]/.test(r.cwd)&&r.cwd.length<2048&&path.parse(r.cwd).root!==r.cwd&&
   Object.keys(r).every(k=>['threadId','turnId','cwd'].includes(k));
}
export function notification(input,format='text'){
 const event=formatEvent(input);
 if(!event)return null;
 const {session_id:threadId,turn_id:turnId}=input;
 const route={threadId,turnId,cwd:String(input.cwd??'').replace(/^\\\\\?\\/,'')};
 const answer=typeof input.last_assistant_message==='string'?input.last_assistant_message:'';
 const content=event.content+(answer.trim()&&input.hook_event_name==='Stop'&&!input.error?'\n\n【完整结果】\n'+sanitize(answer):'');
 return {status:event.status,content,id:turnKey(threadId,turnId),format,source:'hook',
   ...(event.status==='completed'&&validRoute(route)?{route}:{})};
}

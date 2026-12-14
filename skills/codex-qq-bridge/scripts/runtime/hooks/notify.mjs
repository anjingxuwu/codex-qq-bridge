import { existsSync } from 'node:fs';
import { notification,turnKey } from '../bridge/result.mjs';
import { confirmFailure } from './failure.mjs';
import { disabled,ensureService,request,settings,log } from '../bridge/common.mjs';

async function handle(){
  if(existsSync(disabled))return;
  let raw='';
  process.stdin.setEncoding('utf8');
  for await(const chunk of process.stdin){raw+=chunk;if(raw.length>4194304)return;}
  const input=JSON.parse(raw.replace(/^\uFEFF/,''));
  if(input.agent_id||input.agent_type||!input.session_id||!input.turn_id)return;
  const id=turnKey(input.session_id,input.turn_id);
  if(input.hook_event_name==='PostModelRequest'){
    if(input.status!=='failed')return;
    if(!(await confirmFailure(input))){
      log({kind:'hook',id,code:'NO_CONFIRMED_FAILURE'});
      return;
    }
    input.hook_event_name='Stop';
  }
  const event=notification(input,settings.format);
  if(!event)return;
  try{
    await ensureService();
    const result=await request('/notify',event);
    if(!result.ok)log({kind:'hook',id,code:result.code,qqCode:result.qqCode});
  }catch{log({kind:'hook',id,code:'LOCAL_UNAVAILABLE'});}
}
handle().catch(()=>log({kind:'hook',code:'INPUT_ERROR'}));

import { existsSync } from 'node:fs';
import { disabled,log } from './common.mjs';
import { receiver } from './qq.mjs';
import { receive,shutdown,state } from './inbox.mjs';
let instance=null,mode='STARTING',timer=null,busy=false,closing=false,retryAt=0;
export const gatewayStatus=()=>({gateway:mode,...state()});
function status(code){
 if(mode===code)return;
 mode=code;log({kind:'gateway',code});
}
async function disconnect(){
 const old=instance;
 instance=null;
 if(old){
   for(const [type,fn] of old.handlers)old.bot.off(type,fn);
   old.bot.stop();
   await old.run.catch(()=>{});
 }
}
async function tick(){
 if(busy||closing)return;
 busy=true;
 try{
   const {bot,peer,code}=await receiver();
   if(closing)return;
   if(existsSync(disabled)||!bot){
     await disconnect();status(code??'DISABLED');return;
   }
   if(bot===instance?.bot||Date.now()<retryAt)return;
   await disconnect();
   if(closing)return;
   const current={bot,handlers:[]};
   instance=current;
   const on=(type,fn)=>{
     const guard=(...args)=>{if(instance===current&&!closing)return fn(...args);};
     current.handlers.push([type,guard]);bot.on(type,guard);
   };
   on('ready',()=>status('READY'));
   on('resumed',()=>status('READY'));
   on('disconnected',e=>status(e.willReconnect?'RECONNECTING':'DISCONNECTED'));
   on('error',()=>log({kind:'gateway',code:'SDK_ERROR'}));
   on('message',async(ctx,m)=>{
     try{
       if(m.kind!=='c2c'||m.senderId!==peer)return;
       const live=await receiver();
       if(live.bot===bot&&live.peer===peer&&instance===current)await receive(m,peer);
     }catch{log({kind:'inbox',code:'MESSAGE_ERROR'});}
   });
   status('CONNECTING');
   current.run=bot.start().catch(e=>log({kind:'gateway',code:'GATEWAY_ERROR',number:Number(e?.closeCode??e?.bizCode)||undefined})).finally(()=>{
     if(instance===current){
       for(const [type,fn] of current.handlers)bot.off(type,fn);
       instance=null;retryAt=Date.now()+60000;status('RETRY_WAIT');
     }
   });
 }finally{busy=false;}
}
export function startGateway(){
 const step=()=>tick().catch(()=>status('CHECK_FAILED'));
 void step();timer=setInterval(step,1750);
}
export async function stopGateway(){
 closing=true;clearInterval(timer);
 await Promise.allSettled([disconnect(),shutdown()]);
 status('STOPPED');
}

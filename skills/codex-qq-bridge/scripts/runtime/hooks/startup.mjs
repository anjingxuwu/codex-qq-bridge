import {existsSync} from 'node:fs';
import {disabled,ensureService,log} from '../bridge/common.mjs';

// Do not consume, store or forward conversation data. Explicit pauses win.
if(!process.stdin.isTTY)process.stdin.on('error',()=>{}).resume();
if(!existsSync(disabled)){
  try{await ensureService();log({kind:'startup',code:'SERVICE_CHECKED'});}
  catch{log({kind:'startup',code:'LOCAL_UNAVAILABLE'});}
}

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { settings } from './common.mjs';
import { resolveRecipient } from './recipient.mjs';

const profile=join(homedir(),'.dsh','profiles','desktop');
const packages=join(profile,'node_modules','@tencent-connect');
const plugin=join(packages,'dsh-qqbot');
const localRequire=createRequire(join(plugin,'package.json'));
const fromFile=file=>import(pathToFileURL(file).href);
const sha=value=>createHash('sha256').update(value).digest('hex');
let last, bot, target, markdown, authFailureUntil=0, disabledInDsh=false, mask=s=>s;
let loading;
const fail=code=>({ok:false,code});

async function loadBot(){
  const yaml=localRequire('yaml');
  const patch=readFileSync(join(profile,'cordis.patch.yml'),'utf8');
  const prefs=readFileSync(join(homedir(),'.dsh-qqbot','model-prefs.json'),'utf8');
  const digest=sha(JSON.stringify([patch,prefs]));
  if(digest===last&&bot)return;
  bot=null;
  authFailureUntil=0;
  const entries=yaml.parse(patch,{logLevel:'silent',maxAliasCount:20}).filter(e=>e?.id==='im-qqbot');
  disabledInDsh=entries.length===1 && entries[0].disabled===true;
  const c=entries.length===1&&entries[0].config;
  const recipient=resolveRecipient(c,JSON.parse(prefs).sessionIds,settings.bindingSha256);
  if(!c || typeof c.appId!=='string' || !/^\d+$/.test(c.appId) || typeof c.appSecret!=='string' ||
    !c.appSecret || c.appSecret.startsWith('process.env') || c.appSecret==='__FROM_ENV__' ||
    !recipient)throw Error('binding');
  const {buildUserAgent}=await fromFile(join(plugin,'lib','shared','utils.js'));
  const {sendResolvedMarkdown}=await fromFile(join(plugin,'lib','transport','reply-target.js'));
  const {QQBot}=await fromFile(join(packages,'qqbot-nodejs','dist','index.js'));
  if(typeof sendResolvedMarkdown!=='function'||typeof QQBot.prototype.sendText!=='function')throw Error('plugin');
  // Only gateway.mjs may start this instance, after exclusive ownership checks.
  const baseUrl='https://api.bot.qq.com';
  bot=new QQBot({appId:c.appId,appSecret:c.appSecret,baseUrl,tokenBaseUrl:baseUrl,
    userAgent:buildUserAgent(),transport:'websocket',intents:1<<25,
    markdownSupport:false,logger:{info(){},warn(){},error(){}}});
  mask=s=>s.replaceAll(c.appSecret,'[已隐藏]').replaceAll(recipient,'[已隐藏]');
  target={scope:'c2c',targetId:recipient};
  markdown=sendResolvedMarkdown;
  last=digest;
}
export async function verify(){
  try{await (loading??=loadBot().finally(()=>{loading=null;}));return {ok:true,code:'BINDING_MATCHED'};}
  catch(e){return fail(e?.message==='binding'?'BINDING_MISMATCH':'DSH_UNAVAILABLE');}
}
export async function receiver(){
  const state=await verify();
  if(!state.ok||!disabledInDsh)return {code:state.ok?'DSH_OWNS_GATEWAY':state.code};
  return {bot,peer:target.targetId};
}
export async function redactKnown(text){
  if(!(await verify()).ok)throw Error('binding');
  return mask(text);
}
function apiError(e) {
  // Neither the raw SDK error nor its path is safe to log.
  const auth=String(e?.message??'').match(/^Token fetch failed: HTTP (\d{3})|^Failed to get access_token:/);
  const status=Number(e?.httpStatus??auth?.[1]);
  const biz=Number(e?.bizCode??(auth?String(e.message).match(/"(?:err_)?code"\s*:\s*(\d+)/)?.[1]:undefined));
  const result=fail(auth?'QQ_AUTH':status>0?'QQ_REJECTED':'QQ_NETWORK');
  if(Number.isInteger(status)&&status>=100&&status<=599)result.http=status;
  if(Number.isSafeInteger(biz))result.qqCode=biz;
  if(auth && biz===100016)result.reason='INVALID_APPID_OR_SECRET';
  const msg=String(e?.bizMessage??'');
  if(/主动|proactive/i.test(msg))result.reason='PROACTIVE_RESTRICTED';
  else if(/频率|频繁|限流|quota|rate.limit|次数|上限/i.test(msg))result.reason='LIMIT';
  else if(/权限|permission|forbidden/i.test(msg))result.reason='PERMISSION';
  else if(/白名单|whitelist/i.test(msg))result.reason='ALLOWLIST';
  return result;
}
export async function send({format,content,source}){
  const checked=await verify();
  if(!checked.ok)return checked;
  if(source==='hook' && authFailureUntil>Date.now())
    return {ok:false,code:'QQ_AUTH_COOLDOWN',qqCode:100016,reason:'INVALID_APPID_OR_SECRET'};
  try{
    const receipt=format==='markdown'?await markdown(bot,target,content):await bot.sendText(target,content);
    authFailureUntil=0;
    if(typeof receipt?.id==='string'&&receipt.id.trim())return {ok:true,code:'QQ_ACCEPTED'};
    if(receipt?.code||receipt?.err_code)return apiError({httpStatus:200,bizCode:receipt.code??receipt.err_code,bizMessage:receipt.message});
    return fail('QQ_NO_RECEIPT');
  }catch(e){
    const result=apiError(e);
    if(result.reason==='INVALID_APPID_OR_SECRET')authFailureUntil=Date.now()+5*60000;
    return result;
  }
}

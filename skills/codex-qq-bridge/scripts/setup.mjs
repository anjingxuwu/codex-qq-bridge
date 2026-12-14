import fs from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { createServer } from 'node:net';
import { resolveRecipient } from './runtime/bridge/recipient.mjs';

class SetupError extends Error {}
const ensure = (ok, why) => { if (!ok) throw new SetupError(why); };
const read = file => fs.readFileSync(file, 'utf8');
const optional = file => fs.existsSync(file) ? read(file) : null;
const json = text => JSON.parse(text.replace(/^\uFEFF/, ''));
const encode = value => JSON.stringify(value, null, 2) + '\n';
const bind = (app, peer) => createHash('sha256').update(JSON.stringify([app,peer])).digest('hex');
const port = 38761;
const hooks = { SessionStart:10, Stop:55, Interrupt:3, PostModelRequest:70 };
const marker = 'codex-qq-bridge/1';

export function paths(home, node, codex, systemRoot, runtime = join(import.meta.dirname, 'runtime')) {
  const codexHome = join(home,'.codex');
  const profile = join(home,'.dsh','profiles','desktop');
  const base = join(codexHome,'qq-notify');
  return {home,node,codex,profile,base,codexHome,runtime,
    ps:join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    hookFile:join(codexHome,'hooks.json'), patch:join(profile,'cordis.patch.yml'),
    prefs:join(home,'.dsh-qqbot','model-prefs.json'),manifest:join(base,'config','installer.json')};
}

function checkLink(file) {
  const stat = fs.lstatSync(file,{throwIfNoEntry:false});
  ensure(!stat?.isSymbolicLink(), '安装目录或配置是符号链接，请人工核对。');
  return stat;
}

// Verify the exact source before replacing it. Keep no backup of DSH secrets.
function change(file, before, after) {
  if (before === after) return;
  const tmp = file+'.qq-'+randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,after,{flag:'wx',mode:0o600});
    checkLink(file);
    ensure(optional(file)===before, '配置刚被其他程序修改，请重试。');
    fs.renameSync(tmp,file);
  } finally { if(fs.existsSync(tmp))fs.unlinkSync(tmp); }
}

function command(p, event) {
  const script = join(p.base,'hooks',event==='SessionStart'?'startup.mjs':'notify.mjs');
  // Works when Node or USERPROFILE contains spaces. No dynamic prompt text.
  for(const file of [p.node,p.ps,script]){
    ensure(!/["$%!\x60\r\n]/.test(file), '路径包含无法安全引用的命令字符。');
  }
  const quote = s => "'"+s.replaceAll("'","''")+"'";
  const cmd = /^[a-zA-Z0-9_:./\\-]+$/.test(p.node+script) ? p.node+' '+script
    : p.ps+' -NoProfile -NonInteractive -Command "& '+quote(p.node)+' '+quote(script)+'"';
  return {hooks:[{type:'command',command:cmd,async:true,timeout:hooks[event]}]};
}

function config(raw) {
  const doc = raw===null ? {} : json(raw);
  const object=o=>o && typeof o==='object' && !Array.isArray(o);
  ensure(object(doc)&&(!Object.hasOwn(doc,'hooks')||object(doc.hooks)), 'hooks.json 格式异常，已停止。');
  doc.hooks ??= {};
  for (const event of Object.keys(hooks))
    ensure(!Object.hasOwn(doc.hooks,event)||Array.isArray(doc.hooks[event]), '现有 Hook 格式异常，已停止。');
  return doc;
}

function disabledPatch(raw,parse) {
  const before = parse(raw);
  const pick=rows=>Array.isArray(rows)?rows.filter(e=>e?.id==='im-qqbot'):[];
  const qq = pick(before);
  ensure(qq.length===1, 'DSH profile 须有且仅有一个 im-qqbot 条目。');
  if(qq[0].disabled===true) return raw;
  const pattern = /^(-[ \t]+id:[ \t]+["']?im-qqbot["']?[ \t]*(?:#[^\r\n]*)?)(\r?\n)/gm;
  const match = Array.from(raw.matchAll(pattern));
  ensure(match.length===1,'请使用 DSH 的插件管理先停用 QQ 插件，再运行安装。');
  const start = match[0].index + match[0][0].length;
  const end = raw.slice(start).search(/^-\s/m);
  const block=raw.slice(start,end<0?undefined:start+end);
  const next = Object.hasOwn(qq[0],'disabled') ?
    raw.slice(0,start)+block.replace(/^(  disabled:[ \t]*)false([ \t]*(?:#[^\r\n]*)?)$/m,'$1true$2')+raw.slice(start+block.length)
    : raw.slice(0,start)+'  disabled: true'+match[0][2]+raw.slice(start);
  qq[0].disabled=true;
  ensure(isDeepStrictEqual(parse(next),before), '无法只修改 DSH QQ 停用标志，请用 DSH 手动停用 QQ 插件。');
  return next;
}

export function inspect(p) {
  ensure(checkLink(p.codexHome)?.isDirectory(), '请先为本用户打开一次 Codex 桌面端。');
  ensure(!checkLink(p.base), '已有 qq-notify 目录，不会覆盖。请先核对现有安装。');
  for(const f of [p.hookFile,p.patch,p.prefs])checkLink(f);
  ensure(!fs.existsSync(join(p.home,'.dsh','cordis.patch.yml')),'检测到 DSH 上层覆盖配置，请先核对生效的插件。');
  const ten=join(p.profile,'node_modules','@tencent-connect');
  const plugin=join(ten,'dsh-qqbot');
  const required=[p.patch,p.prefs,p.node,p.ps,p.codex,
    join(plugin,'package.json'),join(plugin,'lib','shared','utils.js'),
    join(plugin,'lib','transport','reply-target.js'),join(ten,'qqbot-nodejs','dist','index.js'),
    ...['common','server','codex','recipient','gateway','delivery','control','qq','inbox','result','fulltext'].map(n=>join(p.runtime,'bridge',n+'.mjs')),
    ...['startup','notify','format','failure'].map(n=>join(p.runtime,'hooks',n+'.mjs'))];
  ensure(required.every(f=>fs.statSync(f,{throwIfNoEntry:false})?.isFile()),
    '缺少运行文件。请确认已安装 Codex、DSH 桌面版及 QQ 插件，已绑定并私聊过，且下载了完整的 Skill。');
  const yaml=createRequire(join(plugin,'package.json'))('yaml');
  const parse=s=>yaml.parse(s,{logLevel:'silent',maxAliasCount:20});
  const raw=read(p.patch), after=disabledPatch(raw,parse);
  const bot=parse(raw).find(e=>e?.id==='im-qqbot').config;
  ensure(typeof bot?.appId==='string'&&/^\d+$/.test(bot.appId)&&typeof bot.appSecret==='string'&&
    bot.appSecret.length>0&&bot.appSecret!=='__FROM_ENV__'&&!bot.appSecret.startsWith('process.env'),
    'DSH 中没有可复用的本地绑定。请只在 DSH 内配置机器人。');
  const prefs=read(p.prefs);
  const sessions=json(prefs).sessionIds;
  const prefix='qqbot:'+bot.appId+':c2c:';
  ensure(Object.keys(sessions??{}).some(k=>k.startsWith(prefix)&&
    resolveRecipient(bot,sessions,bind(bot.appId,k.slice(prefix.length)))),
    '没有当前机器人的可用私聊记录。请先正常私聊一轮，并核对 DSH 访问模式。');
  const saved=optional(p.hookFile), doc=config(saved);
  ensure(!/qq-notify|codex-qq-bridge/i.test(JSON.stringify(doc.hooks)),'已有 QQ 通知 Hook，停止重复注册。');
  for(const event of Object.keys(hooks)) (doc.hooks[event]??=[]).push(command(p,event));
  return {raw,after,prefs,saved,next:encode(doc),app:bot.appId,
    verify:peer=>!!resolveRecipient(bot,sessions,bind(bot.appId,peer))};
}

function privateDirectory(dir,p) {
  fs.mkdirSync(dir,{mode:0o700});
  const script=[
    "$ErrorActionPreference='Stop'",
    '$target=$env:QQ_PRIVATE_DIRECTORY',
    '$acl=[IO.Directory]::GetAccessControl($target)',
    '$acl.SetAccessRuleProtection($true,$false)',
    'foreach($sid in @([Security.Principal.WindowsIdentity]::GetCurrent().User,[Security.Principal.SecurityIdentifier]::new("S-1-5-18"))){$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,"FullControl","ContainerInherit,ObjectInherit","None","Allow"))}',
    '[IO.Directory]::SetAccessControl($target,$acl)'
  ].join(';');
  execFileSync(p.ps,['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,stdio:'ignore',env:{...process.env,QQ_PRIVATE_DIRECTORY:dir}});
}

export function install(p, confirmation, peer, makePrivate=privateDirectory) {
  ensure(confirmation===true,'未确认接管，保持现状。');
  const plan=inspect(p);
  ensure(typeof peer==='string'&&/^[\w-]{8,128}$/.test(peer)&&plan.verify(peer),
    'OpenID 与当前绑定及私聊记录不匹配。请在相同机器人私聊用 /bot-me 核对。');
  const tmp=join(p.codexHome,'qq-notify.new-'+randomUUID());
  let installed=false,patched=false;
  try {
    makePrivate(tmp,p);
    for(const dir of ['bridge','hooks','config','logs'])fs.mkdirSync(join(tmp,dir));
    for(const dir of ['bridge','hooks']){
      for(const f of fs.readdirSync(join(p.runtime,dir),{withFileTypes:true})){
        if(f.isFile()&&/^[\w.-]+\.mjs$/.test(f.name))
          fs.copyFileSync(join(p.runtime,dir,f.name),join(tmp,dir,f.name));
      }
    }
    fs.writeFileSync(join(tmp,'config','local.key'),randomBytes(32),{mode:0o600});
    fs.writeFileSync(join(tmp,'config','settings.json'),encode({port,format:'text',bindingSha256:bind(plan.app,peer),codex:p.codex}));
    const prior=config(plan.saved).hooks;
    const existingEvents=Object.keys(hooks).filter(event=>Object.hasOwn(prior,event));
    fs.writeFileSync(join(tmp,'config','installer.json'),encode({owner:marker,node:p.node,existingEvents}));
    fs.writeFileSync(join(tmp,'notify.cmd'),['@echo off','setlocal','set "NODE_OPTIONS="','set "NODE_PATH="',
      '"'+p.node+'" "%~dp0bridge\\control.mjs" %*','exit /b %errorlevel%',''].join('\r\n'));
    ensure(!checkLink(p.base)&&read(p.prefs)===plan.prefs&&read(p.patch)===plan.raw,'安装期间配置发生变化，请重试。');
    fs.renameSync(tmp,p.base);installed=true;
    change(p.patch,plan.raw,plan.after);patched=true;
    change(p.hookFile,plan.saved,plan.next);
  } catch(e) {
    // Never remove a pre-existing install. Roll back only our own exact edit.
    if(patched&&plan.after!==plan.raw)change(p.patch,plan.after,plan.raw);
    if(installed)fs.renameSync(p.base,tmp);
    throw e;
  } finally {
    if(fs.existsSync(tmp))fs.rmSync(tmp,{recursive:true,force:true});
  }
}

export function unregister(p, stop=()=>execFileSync(p.node,[join(p.base,'bridge','control.mjs'),'stop'],{stdio:'ignore',windowsHide:true,timeout:12000})) {
  for(const f of [p.codexHome,p.base,p.manifest,p.hookFile])checkLink(f);
  ensure(fs.existsSync(p.manifest),'未找到由此安装器创建的记录，未修改任何 Hook。');
  const meta=json(read(p.manifest));
  ensure(meta.owner===marker&&typeof meta.node==='string'&&basename(meta.node).toLowerCase()==='node.exe','安装记录无法核验。');
  const saved=optional(p.hookFile), doc=config(saved);
  let removed=0;
  for(const event of Object.keys(hooks)){
    const groups=doc.hooks[event];
    if(!groups)continue;
    const own=command({...p,node:meta.node},event);
    const pos=groups.findIndex(g=>isDeepStrictEqual(g,own));
    if(pos<0)continue;
    groups.splice(pos,1);removed++;
    if(!groups.length&&!meta.existingEvents?.includes(event))delete doc.hooks[event];
  }
  stop();
  if(removed)change(p.hookFile,saved,encode(doc));
  return removed;
}

async function main() {
  let input='';
  process.stdin.setEncoding('utf8');
  for await(const chunk of process.stdin){input+=chunk;ensure(input.length<16384,'输入过长。');}
  const req=json(input);
  const p=paths(homedir(),process.execPath,req.codex,process.env.SystemRoot);
  ensure(!process.env.CODEX_HOME||resolve(process.env.CODEX_HOME).toLowerCase()===p.codexHome.toLowerCase(),
    '当前安装器只管理默认的 .codex 用户目录。');
  if(req.mode==='unregister'){
    const n=unregister(p);
    console.log('已暂停桥接并移除 '+n+' 条完全匹配的 Hook。已保留数据目录和 DSH 设置。');
    if(n!==4)console.log('请手工核对未自动移除的自定义 Hook。');
    return;
  }
  ensure(req.mode==='check'||req.mode==='install','请从 setup.ps1 运行。');
  inspect(p);
  await new Promise((ok,fail)=>{
    const server=createServer();
    server.once('error',()=>fail(new SetupError('本机 38761 端口不可用，请检查是否已在运行。')));
    server.listen({host:'127.0.0.1',port,exclusive:true},()=>server.close(ok));
  });
  if(req.mode==='check'){console.log('预检通过。未更改配置，未验证腾讯服务器鉴权。');return;}
  install(p,req.confirmed,req.peer);
  console.log('安装完成。请在 Codex 设置的 Hooks 或 CLI /hooks 中审阅并信任本安装的 4 条命令。');
  console.log('新开会话后，在 PowerShell 中运行 & "$HOME\\.codex\\qq-notify\\notify.cmd" status 查看状态。');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main().catch(e=>{
    console.error(e instanceof SetupError?e.message:'操作失败。请检查 profile 格式、依赖、文件权限及服务状态。未输出原始异常或凭据。');
    process.exitCode=1;
  });
}

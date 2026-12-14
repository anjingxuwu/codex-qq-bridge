import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import fs from 'node:fs';
import {install,unregister,inspect,paths} from './setup.mjs';

const original={description:'keep',hooks:{Stop:[{hooks:[{type:'command',command:'echo original'}]}],SessionStart:[]}};
const peer='fictional_peer_001';
const patch='- id: other-entry\r\n  name: keep\r\n- id: im-qqbot\r\n  config:\r\n    appId: "123"\r\n    appSecret: "fixture-only"\r\n    access:\r\n      c2cMode: open\r\n';
function fixture(t){
  const parent=/["$%!\x60]/.test(tmpdir())?import.meta.dirname:tmpdir();
  const home=fs.mkdtempSync(join(parent,'qq fixture '));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const file=(path,data='')=>{fs.mkdirSync(join(path,'..'),{recursive:true});fs.writeFileSync(path,data);};
  const p=paths(home,process.execPath,join(home,'fake-codex.exe'),join(home,'Windows'));
  const modules=join(p.profile,'node_modules');
  const ten=join(modules,'@tencent-connect');
  const plugin=join(ten,'dsh-qqbot');
  file(p.ps);file(p.codex);file(p.patch,patch);
  file(p.hookFile,JSON.stringify(original));
  file(join(p.codexHome,'config.toml'),'# preserved\n');
  file(join(plugin,'package.json'),'{}');
  for(const item of ['lib/shared/utils.js','lib/transport/reply-target.js'])file(join(plugin,item));
  file(join(ten,'qqbot-nodejs/dist/index.js'));
  // A tiny fixture parser supplies the same object shape without fetching npm dependencies.
  file(join(modules,'yaml/index.js'),"exports.parse=s=>[{id:'other-entry',name:'keep'},{id:'im-qqbot',...(s.includes('disabled: true')?{disabled:true}:{}),config:{appId:'123',appSecret:'fixture-only',access:{c2cMode:'open'}}}];");
  file(p.prefs,JSON.stringify({sessionIds:{['qqbot:123:c2c:'+peer]:'demo','qqbot:123:c2c:outside_peer':'other'}}));
  return p;
}
const mkdir=dir=>fs.mkdirSync(dir);
const read=path=>fs.readFileSync(path,'utf8');
test('dry run, explicit binding, exact merge and unregister in an isolated profile',t=>{
  const p=fixture(t);
  inspect(p);
  assert.equal(fs.existsSync(p.base),false);
  assert.equal(read(p.patch),patch);
  assert.throws(()=>install(p,false,peer,mkdir));
  assert.throws(()=>install(p,true,'different_peer',mkdir));
  assert.equal(read(p.patch),patch);
  install(p,true,peer,mkdir);
  const merged=JSON.parse(read(p.hookFile));
  assert.equal(merged.description,'keep');
  assert.deepEqual(merged.hooks.Stop[0],original.hooks.Stop[0]);
  for(const event of ['SessionStart','Stop','Interrupt','PostModelRequest']){
    const handler=merged.hooks[event].at(-1).hooks[0];
    assert.equal(handler.async,true);
    assert(handler.command.includes(event==='SessionStart'?'startup.mjs':'notify.mjs'));
  }
  assert.equal(merged.hooks.SubagentStop,undefined);
  assert.equal(read(p.patch),patch.replace('id: im-qqbot\r\n','id: im-qqbot\r\n  disabled: true\r\n'));
  assert.equal(read(join(p.codexHome,'config.toml')),'# preserved\n');
  const key=fs.readFileSync(join(p.base,'config/local.key'));
  assert.equal(key.length,32);
  const files=fs.readdirSync(p.base,{recursive:true,withFileTypes:true}).filter(f=>f.isFile());
  for(const f of files){
    const body=read(join(f.parentPath,f.name));
    assert(!body.includes(peer)&&!body.includes('fixture-only'));
  }
  assert.throws(()=>install(p,true,peer,mkdir));
  assert.deepEqual(fs.readFileSync(join(p.base,'config/local.key')),key);
  let stopped=false;
  assert.equal(unregister(p,()=>{stopped=true;}),4);
  assert(stopped);
  assert.deepEqual(JSON.parse(read(p.hookFile)),original);
  assert.equal(read(join(p.codexHome,'config.toml')),'# preserved\n');
});
test('existing bridge reference conflicts, unchanged setup when user cancels',t=>{
  const p=fixture(t);
  const text=JSON.stringify({hooks:{Stop:[{hooks:[{type:'command',command:'node qq-notify/hooks/notify.mjs'}]}]}});
  fs.writeFileSync(p.hookFile,text);
  assert.throws(()=>install(p,true,peer,mkdir));
  assert.equal(read(p.patch),patch);
  assert.equal(read(p.hookFile),text);
  assert(!fs.existsSync(p.base));
});
test('concurrent hooks edit leaves DSH and the new user hooks intact',t=>{
  const p=fixture(t);
  const newer='{"hooks":{}}';
  assert.throws(()=>install(p,true,peer,d=>{mkdir(d);fs.writeFileSync(p.hookFile,newer);}));
  assert.equal(read(p.patch),patch);
  assert.equal(read(p.hookFile),newer);
  assert(!fs.existsSync(p.base));
});

import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {tmpdir} from 'node:os';
const repo=path.resolve(import.meta.dirname,'..');
const source=path.join(repo,'skills','codex-qq-bridge','scripts');
const parent=/["$%!\x60]/.test(tmpdir())?import.meta.dirname:tmpdir();
const dir=fs.mkdtempSync(path.join(parent,'qq-tests-'));
try{
 const runtime=path.join(dir,'runtime');
 fs.mkdirSync(runtime);
 for(const name of ['bridge','hooks'])fs.cpSync(path.join(source,'runtime',name),path.join(runtime,name),{recursive:true});
 for(const name of ['setup.mjs','setup.test.mjs'])fs.copyFileSync(path.join(source,name),path.join(dir,name));
 fs.mkdirSync(path.join(runtime,'config'));
 fs.mkdirSync(path.join(runtime,'logs'));
 fs.writeFileSync(path.join(runtime,'config','local.key'),randomBytes(32));
 fs.writeFileSync(path.join(runtime,'config','settings.json'),JSON.stringify({port:38761,format:'text'}));
 const files=fs.readdirSync(dir,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()&&f.name.endsWith('.test.mjs')).map(f=>path.join(f.parentPath,f.name));
 const tests=spawnSync(process.execPath,['--test',...files],{windowsHide:true,cwd:dir,stdio:'inherit'});
 process.exitCode=tests.status??1;
}finally{fs.rmSync(dir,{recursive:true,force:true});}

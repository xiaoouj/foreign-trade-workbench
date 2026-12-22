import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
test('Sidebar branding requires authentication and company permissions', {timeout:90000}, async t=>{
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'ftw-rbac-')), password=crypto.randomUUID();
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
 const server=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,FTW_DATA_DIR:data,FTW_STORAGE:'json',PORT:String(port),FTW_ADMIN_PASSWORD:password},stdio:['ignore','pipe','pipe']});
 let log='';server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
 t.after(async()=>{if(server.exitCode===null){server.kill('SIGTERM');await once(server,'exit');}await fs.rm(data,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+port;
 for(let n=0;n<200;n++){if(server.exitCode!==null)throw Error(log);try{if((await fetch(base+'/api/version')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const req=(method,p,user,body)=>fetch(base+p,{method,headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer '+user.token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const json=async(method,p,user,body,status=200)=>{const r=await req(method,p,user,body);const out=await r.json();assert.equal(r.status,status,`${method} ${p}: ${JSON.stringify(out)}`);return out;};
 const admin=await json('POST','/api/login',null,{username:'admin',password});
 const createUser=async(username,role,managerId)=>{await json('POST','/api/users',admin,{username,name:username,password,role,managerId},201);return json('POST','/api/login',null,{username,password});};
 const manager=await createUser('manager','manager'), otherManager=await createUser('otherManager','manager');
 const sales=await createUser('sales','sales',manager.id), outsider=await createUser('outsider','sales',otherManager.id);
 await t.test('shared sidebar artwork, settings isolation and stale edits', async()=>{
  const p='/api/settings/sidebar-logo';
  const preset={value:'catalog',revision:0};
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  await json('GET',p,null,undefined,401);
  await json('PUT',p,null,preset,401);
  assert.deepEqual(await json('GET',p,sales),preset);
  await json('PUT',p,sales,{value:'ca',revision:0},403);
  await json('PUT','/api/settings',sales,{sidebarLogo:preset},403);
  await json('PUT','/api/settings',admin,{sidebarLogo:preset},400);
  for(const invalid of ['data:image/svg+xml;base64,PHN2Zz4=',null, 'wrong','data:image/png;base64,eHl6', 'https://sample.invalid/a.png','data:image/png;base64,'+'a'.repeat(360000)]) {
    await json('PUT',p,manager,{revision:0,value:invalid},400);
  }
  const before=await json('GET','/api/settings',admin);
  const saved=await json('PUT',p,manager,{value:image,revision:0});
  assert.deepEqual(saved,{value:image,revision:1});
  assert.deepEqual(await json('GET',p,outsider),saved);
  assert.deepEqual(await json('GET','/api/settings',admin),before);
  await json('PUT',p,admin,{value:'ca',revision:0},409);
  await json('PUT','/api/settings',sales,{uiPrefs:{[sales.id]:{clientColOrder:['name','owner']}}});
  await json('PUT','/api/settings',admin,{inquirySources:['test-origin']});
  assert.deepEqual(await json('GET',p,admin),saved);
  const ca=await json('PUT',p,admin,{value:'ca',revision:1});
  assert.deepEqual(await json('GET',p,sales),ca);
  const restored=await json('PUT',p,manager,{value:'catalog',revision:2});
  assert.deepEqual(restored,{value:'catalog',revision:3});
  assert.deepEqual((await json('GET','/api/settings',admin)).inquirySources,['test-origin']);
  assert.deepEqual((await json('GET','/api/settings',sales)).uiPrefs[sales.id].clientColOrder,['name','owner']);
 });
});

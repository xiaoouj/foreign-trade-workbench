import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

test('freight API', {timeout:45000}, async context => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'order-workflow-')),password=randomUUID();
  const probe=http.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
  const child=spawn(process.execPath,['server.js'],{cwd:new URL('..',import.meta.url),env:{...process.env,FTW_DATA_DIR:dir,FTW_STORAGE:'json',FTW_ADMIN_PASSWORD:password,PORT:String(port)},stdio:['ignore','pipe','pipe']});
  let log='';child.stdout.on('data',v=>log+=v);child.stderr.on('data',v=>log+=v);
  context.after(async()=>{if(child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}await fs.rm(dir,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${port}`;
  let ready=false;for(let i=0;i<250;i++){try{if((await fetch(base+'/api/version')).ok){ready=true;break;}}catch{}if(child.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100));}assert(ready,log);
  let token;
  const request=(p,method='GET',body,auth=token)=>fetch(base+p,{method,headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(5000)});
  const call=async(p,method,body,status=200,auth=token)=>{const r=await request(p,method,body,auth);assert.equal(r.status,status,await r.clone().text());return r.json();};
  token=(await call('/api/login','POST',{username:'admin',password})).token;
  const order=async(orderNo,paidPercent=100,status='已发货')=>call('/api/orders','POST',{orderNo,amount:1500,currency:'CNY',paidPercent,status},201);
  const ship=(o,n,status='已发货')=>call('/api/shipments','POST',{orderNo:o.orderNo,shipmentNo:n,status,freightCost:1500,freight:{paid:999}},201);
  const a=await order('F001'),b=await order('F002',50),old=await order('F003',100,'已完成');
  let s=await ship(a,'A'),t=await ship(a,'B'),u=await ship(b,'C');
  assert.equal(s.freight,undefined);
  const action=(action,rows,data={},status=200)=>call('/api/shipments/freight','POST',{action,items:rows.map(r=>({id:r.id,version:r.updatedAt,amount:'10.01'})),...data},status);
  const bill={currency:'CNY',agent:'本地测试货代',date:'2026-12-01',mode:'海运',terms:'FOB',lines:[{name:'港杂',amount:'10.01'}]};
  const payment={date:'2020-01-01',ref:'测试付款'};
  await call('/api/orders/'+a.id,'PUT',{status:'已完成'},409);
  await action('bill',[s],{...bill,final:true,ids:[s.id]},409);
  await action('bill',[s],{...bill,lines:[{name:'错误',amount:0}]},409);
  const stale=s;
  [s]=(await action('bill',[s],{...bill,final:true,ids:[s.id,t.id]})).shipments;
  await action('pay',[stale],payment,409);
  await call('/api/shipments/'+s.id,'DELETE',{},409);
  await call('/api/shipments/'+s.id,'PUT',{orderNo:b.orderNo},409);
  [u]=(await action('bill',[u],{...bill,final:true,ids:[u.id]})).shipments;
  await action('pay',[s,t],payment,409);
  assert.equal((await call('/api/shipments')).find(r=>r.id===s.id).freight.paid,0);
  let changes=await action('pay',[s,u],payment);
  assert.equal(changes.orders.length,0);
  [s,u]=changes.shipments;
  assert.equal(s.freight.payments[0].batch,u.freight.payments[0].batch);
  await action('pay',[u],payment,409);
  changes=await action('waive',[t],{reason:'到付'});
  assert.equal(changes.orders[0].status,'已完成');
  assert.equal((await call('/api/orders/'+b.id,'PUT',{paidPercent:100})).status,'已完成');
  changes=await action('bill',[s],{...bill,lines:[...bill.lines,{name:'补收',amount:'10.01'}]});
  assert.equal(changes.orders[0].status,'已发货');
  assert.equal((await action('pay',changes.shipments,payment)).orders[0].status,'已完成');
  const result=await call('/api/orders');
  assert.deepEqual(result.find(r=>r.id===old.id),old);
  assert.equal(result.find(r=>r.id===a.id).amount,1500);
  assert.equal((await call('/api/shipments')).find(r=>r.id===s.id).freightCost,1500);
});

test('MySQL settlement updates only status and rolls back a failed order update',async()=>{
  const {commitFreight}=await import('../db/dal.js');
  const events=[];
  const conn={beginTransaction:async()=>events.push('begin'),query:async(sql,args)=>{
    if(sql.startsWith('UPDATE shipments')){events.push(args[1]);return [{affectedRows:1}]}
    assert.equal(sql,'UPDATE orders SET status=?, updatedAt=? WHERE id=?');
    events.push(args[2]);throw Error('storage failure');
  },rollback:async()=>events.push('rollback'),release:()=>events.push('release')};
  await assert.rejects(commitFreight({orders:[{id:'o1'}],shipments:[{id:'s1'}]},conn),/storage failure/);
  assert.deepEqual(events,['begin','s1','o1','rollback','release']);
});

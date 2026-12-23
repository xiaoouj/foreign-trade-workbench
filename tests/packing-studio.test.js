import test from 'node:test';
import assert from 'node:assert/strict';
import {LoadEngine as E} from '../public/packing/layout-engine.js';
import {solve, containerSpec, encode, decode} from '../public/packing/plan-codec.js';

const base={name:'托盘',l:63,w:43,h:10,rot:'upright',qty:100,kg:1,pack:'pallet',category:'同组',stackable:true,layers:0};
function checkRoundTrip(settings){
  const layout=solve(settings);
  const bins=layout.bins.map((_,i)=>E.view(layout,i,settings.ratio));
  const payload=encode({settings,bins});
  assert(JSON.stringify(payload).length<4*1024*1024);
  const reloaded=decode(JSON.parse(JSON.stringify({...payload,id:'test',createdAt:1,name:'装柜'})));
  assert.equal(reloaded.bins.length,bins.length);
  assert.equal(reloaded.settings.mode,settings.mode);
  const geom=({t,x,y,z,l,w,h,k,layers,pack})=>[t,x,y,z,l,w,h,k,layers,pack];
  for(const [i,b] of bins.entries()){
    const reopened=reloaded.bins[i];
    assert.deepEqual(reopened.pieces.map(geom),b.pieces.map(geom));
    for(const k of ['end','spare','gap','kg','volume','area'])assert(Math.abs(reopened[k]-b[k])<1e-6,k);
  }
  return reloaded;
}
for(const mode of ['normal','group','flat'])test('CRM packing snapshot preserves every piece and gap — '+mode,()=>{
  const c=E.cabin('20GP');
  const d=checkRoundTrip({mode,c,manual:true,ratio:.65,items:[base,
    {...base,name:'卷材',pack:'cylinder',l:95,w:95,qty:16,stackable:false,layers:1},
    {...base,name:'木箱',pack:'wood',l:114,h:109,qty:4,stackable:true,layers:2}]});
  assert.equal(d.settings.items[0].category,base.category);
  assert.equal(d.settings.items[0].layers,0);
  assert(d.bins.length>1);
});
test('old CRM snapshot opens without solving, including original empty margin and unplaced cargo',()=>{
  const input={items:[{name:'旧方案',l:100,h:60,w:80,qty:1,rotMode:'fixed',weight:1},
      {name:'超长',l:1050,h:60,w:80,qty:1,rotMode:'fixed',weight:1}],
    container:{l:300,w:200,h:150,doorW:0,doorH:0,maxWeight:0,margin:2},type:'custom'};
  // A synthetic saved layout with a deliberately non-optimal position.
  const result={container:input.container,containers:[{placed:[
    {typeIndex:0,position:{x:123,y:0,z:2},size:{x:100,y:60,z:80},weight:1}
  ]}],unpackedSummary:[{typeIndex:1,count:1}]};
  const before=JSON.stringify(result);
  const doc=decode({input,result,name:'原始方案'});
  assert.deepEqual(doc.missing,['超长 × 1']);assert.equal(doc.bins[0].spare,77);
  assert.equal(doc.settings.items[0].stackable,false);
  assert.equal(doc.settings.c.unlimited,true);
  assert.equal(JSON.stringify(result),before);
  result.containers[0].placed[0].typeIndex=4;
  assert.throws(()=>decode({input,result}));
});
test('5000-piece plan fits the CRM limit, layers respect opt-in, margin and payload',()=>{
  const c=containerSpec({l:1202,w:235,h:269,maxWeight:26380,margin:10},'custom');
  const d=checkRoundTrip({mode:'normal',ratio:.7,c,manual:false,items:[{...base,qty:5000}]});
  assert.equal(d.bins[0].pieces[0].layers,25);
  assert(d.bins.every(b=>b.spare>=10-1e-5));
  const off=solve({mode:'normal',c,items:[{...base,stackable:false}]});
  assert.equal(off.bins[0].up,0);
  assert.throws(()=>solve({mode:'normal',c,items:[{...base,qty:5001}]}),/5,000/);
  assert.throws(()=>containerSpec({...c,doorH:0,doorW:200},'custom'),/柜门/);
});

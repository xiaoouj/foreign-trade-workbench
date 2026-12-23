import test from 'node:test';
import assert from 'node:assert/strict';
import {LoadEngine as E} from '../public/packing/layout-engine.js';

// Synthetic geometry only: these dimensions/weights are not a loading approval.
// The floor is exactly the size of A, so separate floor placement needs another bin.
const container={l:100,w:100,h:100,doorW:100,doorH:100,kg:1000};
const A={name:'A 木箱（测试）',pack:'wood',l:100,w:100,h:40,qty:1,kg:100,
  rot:'fixed',stackable:true,layers:2,category:'同组'};
const B={...A,name:'B 配件箱（测试）',pack:'box',l:80,w:80,h:30,kg:10};

function arrange(mode,items){
  const plan=E.plan(items,container,mode,true);
  return plan.bins.map((_,i)=>E.view(plan,i).pieces);
}

function verifySeparate(bins){
  assert.equal(bins.length,2,'当前规则将两个清单行放到不同柜');
  assert.deepEqual(bins.map(b=>b.length),[1,1]);
  assert(bins.every(b=>b[0].y===0),'两件均落地');
  assert.deepEqual(bins.flat().map(p=>p.t).sort((a,b)=>a-b),[0,1]);
}

// Characterization of the existing modes, not a ban on a future opt-in mode.
// Keep these tests for the default behaviour when mixed stacking has not been enabled.
for(const mode of ['normal','group','flat']){
  test(mode+' / 同一清单行可叠放两件',()=>{
    const bins=arrange(mode,[{...A,qty:2}]);
    assert.equal(bins.length,1);
    assert.equal(bins[0].length,2);
    const parts=bins[0].slice().sort((a,b)=>a.y-b.y);
    assert.deepEqual(parts.map(p=>[p.t,p.x,p.y,p.z]),[[0,0,0,0],[0,0,40,0]]);
  });
  test(mode+' / 同名同尺寸不同清单行不会自动混叠',()=>{
    verifySeparate(arrange(mode,[{...A},{...A}]));
  });
  test(mode+' / 不同货物同类别不会自动混叠',()=>{
    verifySeparate(arrange(mode,[{...A},{...B}]));
  });
}

// A red geometric acceptance probe for the planned mixed-stacking feature.
// It deliberately calls today's solver, so it is expected to fail until that
// feature has an explicit opt-in. Replace this call with the chosen opt-in API
// before removing TODO; stackable=true alone must not authorize mixed loading.
// Actual acceptance will also need separate top-load/air-gap/support/compatibility
// constraints and negative tests; this synthetic case cannot certify real cargo.
test('混合叠放待实现：经许可的小箱位于大箱顶面，几何上只需一柜',
  {todo:'尚未实现混叠专用入口与承托约束；当前应复现两柜'},
  ()=>{
    const bins=arrange('normal',[{...A},{...B}]);
    assert.equal(bins.length,1,'启用混合叠放后，模拟布局应为一柜');
    assert.equal(bins[0].length,2);
    const lower=bins[0].find(p=>p.t===0),upper=bins[0].find(p=>p.t===1);
    assert(lower&&upper);
    assert.equal(lower.y,0);
    assert.equal(upper.y,lower.y+lower.h);
    assert(upper.x>=lower.x&&upper.x+upper.l<=lower.x+lower.l);
    assert(upper.z>=lower.z&&upper.z+upper.w<=lower.z+lower.w);
    assert(upper.y+upper.h<=container.h);
  });

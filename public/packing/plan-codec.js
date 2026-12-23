/* Persist to the existing /api/packing-plans contract. Old snapshots are
   always read from stored X/Y/Z coordinates. Recalculation is opt-in. */
import {LoadEngine as engine} from './layout-engine.js?v=20261222load1';
export const modes={normal:'普通装柜',group:'同类集中',flat:'平铺装柜',legacy:'历史排布'};
const valid=n=>Number.isFinite(n)&&n>=0;
const positive=n=>valid(n)&&n>0;
const check=(ok,msg='方案数据不完整，原记录已保留。')=>{if(!ok)throw Error(msg)};
const rotOf=it=>['upright','free','fixed'].includes(it.rotMode)?it.rotMode:'upright';

export function containerSpec(raw,type){
  const {l,w,h,maxWeight=0,margin=0,doorW=0,doorH=0}=raw;
  check([l,w,h].every(positive)&&[maxWeight,margin,doorW,doorH].every(valid),'请检查柜内尺寸和载重。');
  check(!!doorW===!!doorH&&doorW<=w&&doorH<=h,'请同时填写柜门宽高，且不要超过柜内宽高。');
  check(margin<Math.min(l,doorW||w,doorH||h),'预留必须小于可用尺寸。');
  const id=Object.hasOwn(engine.cabins,type)?type:'custom';
  return {id,l,w,h,kg:maxWeight||Number.MAX_VALUE,doorW:doorW||w,doorH:doorH||h,margin,unlimited:!maxWeight};
}
export function usable(c){
  const d=c.margin||0;
  return {...c,l:c.l-d,w:c.w-d,h:c.h-d,doorW:c.doorW-d,doorH:c.doorH-d};
}
export function solve(settings){
  const {items,mode,manual,c}=settings;
  const result=engine.plan(items,usable(c),mode,manual);
  // The ruler and utilization are measured against the physical cabinet.
  result.c=c;return result;
}
export function encode(snapshot){
  const {settings:{mode,c,items,ratio,manual},bins}=snapshot;
  const container={l:c.l,w:c.w,h:c.h,maxWeight:c.unlimited?0:c.kg,
    doorW:c.doorW,doorH:c.doorH,margin:c.margin||0};
  const input={format:'studio-v1',container,type:c.id,mode,manual,ratio,solverKey:mode,
    items:items.map((it,colorIndex)=>({name:it.name,l:it.l,w:it.w,h:it.h,qty:it.qty,
      weight:it.kg,rotMode:it.rot,pack:it.pack,category:it.category||'',
      stackable:!!it.stackable,layers:it.layers,fragile:!it.stackable,colorIndex}))};
  const containers=bins.map(b=>{
    const placed=b.pieces.map(p=>({typeIndex:p.t,position:{x:p.x,y:p.y,z:p.z},size:{x:p.l,y:p.h,z:p.w},
      weight:items[p.t].kg,k:p.k,layers:p.layers}));
    return {placed,gap:b.gap,solverLabel:modes[mode],unpackedSummary:[],stats:{
      placedCount:placed.length,placedWeight:b.kg,placedVolume:b.volume*1e6,utilization:b.occupied*100,
      containerVolume:c.l*c.w*c.h,maxWeight:container.maxWeight,weightRate:c.unlimited?0:b.kg/c.kg*100}};
  });
  const totalCount=items.reduce((n,a)=>n+a.qty,0),placedCount=containers.reduce((n,b)=>n+b.placed.length,0);
  check(totalCount===placedCount&&placedCount<=5000,'请检查装入的件数。');
  const room=usable(c);
  return {input,result:{container,usable:{...container,l:room.l,w:room.w,h:room.h},containers,
    stats:{totalCount,placedCount},unpackedSummary:[],solverLabel:modes[mode]}};
}
export function decode(plan){
  const {input,result}=plan;
  check(Array.isArray(input?.items)&&input.items.length>0&&input.items.length<=5000&&
    Array.isArray(result?.containers)&&result.containers.length<=5000);
  const legacy=input.format!=='studio-v1';
  const c=containerSpec(input.container,input.type),mode=legacy?'legacy':input.mode;
  check(Object.hasOwn(modes,mode));
  const items=input.items.map((a,i)=>{
    check(a&&[a.l,a.w,a.h].every(positive)&&Number.isInteger(a.qty)&&a.qty>0&&valid(a.weight??0));
    const pack=legacy?'box':a.pack;
    check(Object.hasOwn(engine.packs,pack));
    if(!legacy)check(typeof a.stackable==='boolean'&&Number.isSafeInteger(a.layers)&&a.layers>=0);
    return engine.specification({name:String(a.name||'货物 '+(i+1)),l:a.l,w:a.w,h:a.h,
      kg:a.weight||0,qty:a.qty,rot:rotOf(a),pack,category:String(a.category||''),
      stackable:!legacy&&a.stackable,layers:legacy?1:a.layers});
  });
  const counts=items.map(()=>0);
  const bins=result.containers.map(bin=>{
    check(Array.isArray(bin?.placed));
    let area=0,kg=0,volume=0,end=0;
    const pieces=bin.placed.map((b,j)=>{
      const t=b.typeIndex,it=items[t];
      check(Number.isInteger(t)&&it&&b.position&&b.size);
      const {x,y,z}=b.position,{x:l,y:h,z:w}=b.size;
      check([x,y,z].every(valid)&&[l,w,h].every(positive)&&x+l<=c.l+1e-4&&y+h<=c.h+1e-4&&z+w<=c.w+1e-4);
      if(!legacy)check(Number.isInteger(b.k)&&b.k>=0&&Number.isInteger(b.layers)&&b.layers>b.k);
      const a=it.pack==='cylinder'?Math.PI*l*l/4:l*w;
      counts[t]++;kg+=it.kg;volume+=a*h/1e6;end=Math.max(end,x+l);
      if(y<1e-6)area+=a/(c.l*c.w);
      return {t,x,y,z,l,w,h,num:j+1,pack:it.pack,k:legacy?0:b.k,layers:legacy?1:b.layers};
    });
    return {pieces,kg,volume,area,end,occupied:volume*1e6/(c.l*c.w*c.h),spare:Math.max(0,c.l-end),gap:valid(bin.gap)?bin.gap:0};
  });
  const missing=items.flatMap((it,t)=>counts[t]<it.qty?[it.name+' × '+(it.qty-counts[t])]:[]);
  check(counts.every((n,t)=>n<=items[t].qty)&&counts.reduce((s,v)=>s+v,0)<=5000&&(!missing.length||legacy));
  const ratio=valid(input.ratio)&&input.ratio<=1?input.ratio:.8;
  return {legacy,missing,savedAt:Number(plan.createdAt)||0,sourceId:plan.id,name:String(plan.name||'装柜方案'),
    link:{orderId:plan.orderId||'',quoteId:plan.quoteId||''},
    settings:{sample:'original',title:String(plan.name||''),c,items,mode,manual:!legacy&&!!input.manual,ratio},bins};
}

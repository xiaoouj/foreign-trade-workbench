/* Geometry for the packing workspace. Centimetres, kg. X: closed end to door, Z: transverse, Y: up. */
const LoadEngine = (() => {
  'use strict';
  const EPS = 1e-6;
  const cabins = {
    '20GP':[589,235,239,28200], '40GP':[1202,235,239,26750],
    '40HQ':[1202,235,269,26380], '45HQ':[1310,245,269,27500]
  };
  const defaults = [
    {name:'货物 1',pack:'box',l:100,w:60,h:60,qty:1,kg:0,rot:'upright',layers:1,stackable:false}
  ];
  const intersect=(a,b,k,d)=>Math.min(a[k]+a[d],b[k]+b[d])-Math.max(a[k],b[k])>EPS;
  const order=(a,b)=>a.x-b.x||a.l-b.l||a.z-b.z;
  const fits=(a,b)=>a.l<=b.l+EPS&&a.w<=b.w+EPS;
  const lex=(a,b)=>{for(let i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>EPS)return a[i]-b[i];return 0};
  const packs={box:'普通箱',wood:'木箱',pallet:'托盘',cylinder:'圆柱'};
  function specification(it){
    const pack=it.pack||'box',a={...it,pack};
    // An explicit opt-in is required. Preserve the layer setting of legacy box plans.
    a.stackable=it.stackable??(pack!=='cylinder'&&it.layers!==undefined&&it.layers!==1);
    a.layers=a.stackable?(it.layers==null||it.layers===''?0:it.layers):1;
    if(pack==='pallet'&&a.rot==='free')a.rot='upright';
    if(pack==='cylinder'){
      a.w=a.l; // l stores the outside diameter
      a.rot='upright';
    }
    return a;
  }
  function allowed(input,c){
    const it=specification(input);
    const {l,w,h,rot}=it;
    const vs=[[l,w,h]];
    if(rot!=='fixed')vs.push([w,l,h]);
    if(rot==='free')vs.push([l,h,w],[h,l,w],[h,w,l],[w,h,l]);
    return vs.map(([l,w,h],i)=>({l,w,h,i})).filter((a,j,list)=>
      fits(a,c)&&a.h<=c.h+EPS&&a.w<=c.doorW+EPS&&a.h<=c.doorH+EPS&&
      list.findIndex(b=>b.l===a.l&&b.w===a.w&&b.h===a.h)===j);
  }
  function stackLimit(it,c,opts=allowed(it,c)){
    const height=Math.min(...opts.map(o=>o.h));
    const capacity=Math.floor((c.h+EPS)/height);
    const load=it.kg?Math.floor((c.kg+EPS)/it.kg):Infinity;
    return Math.min(capacity,load,it.stackable?(it.layers||Infinity):1);
  }
  function validate(items,c){
    if(![c.l,c.w,c.h,c.doorW,c.doorH,c.kg].every(n=>Number.isFinite(n)&&n>0)
        ||c.doorW>c.w||c.doorH>c.h)throw Error('请检查柜内尺寸、门宽、门高和载重。');
    if(!items.length||items.length>5000)throw Error('请添加货物，最多 5,000 项。');
    let count=0;
    for(const it of items){
      if(!it.name.trim())throw Error('请填写货物名称。');
      if(!Object.hasOwn(packs,it.pack)||![it.l,it.w,it.h].every(n=>n>=.01&&Number.isFinite(n))||
        !['free','fixed','upright'].includes(it.rot))throw Error(it.name+' 的外尺寸须至少为 0.01 cm，请检查尺寸和摆放要求。');
      if(!Number.isSafeInteger(it.qty)||it.qty<1)throw Error(it.name+' 的总件数须为正整数。');
      if(!Number.isSafeInteger(it.layers)||it.layers<0)throw Error(it.name+' 的层数请填正整数，留空或填 0 可自动计算。');
      if(!Number.isFinite(it.kg)||it.kg<0)throw Error(it.name+' 的单重不能为负或留空。');
      if(!allowed(it,c).length)throw Error(it.name+' 按允许的朝向无法通过柜门或放入柜内。');
      if(it.kg>c.kg)throw Error(it.name+' 单件已超出最大载重。');
      count+=it.qty;
    }
    if(count>5000)throw Error('本次共 '+count+' 件，单次最多试算 5,000 件。');
  }
  const circle=p=>p.pack==='cylinder';
  const area=p=>circle(p)?Math.PI*p.l*p.l/4:p.l*p.w;
  // The minimum signed X offset between successive footprints with these Z coordinates.
  // Null means their lateral spans don't overlap. Cylinders can nest into adjacent lanes.
  function advance(a,b){
    if(!intersect(a,b,'z','w'))return null;
    if(!circle(a)&&!circle(b))return a.l;
    const dz=Math.abs(a.z+a.w/2-b.z-b.w/2);
    if(circle(a)&&circle(b)){
      const r=(a.l+b.l)/2;
      return (a.l-b.l)/2+Math.sqrt(Math.max(0,r*r-dz*dz));
    }
    const cyl=circle(a)?a:b,box=cyl===a?b:a,r=cyl.l/2;
    const d=Math.max(0,dz-box.w/2);
    return (a.l-b.l+box.l)/2+Math.sqrt(Math.max(0,r*r-d*d));
  }
  function distance(a,b){
    const dx=Math.abs(a.x+a.l/2-b.x-b.l/2),dz=Math.abs(a.z+a.w/2-b.z-b.w/2);
    if(circle(a)&&circle(b))return Math.hypot(dx,dz)-(a.l+b.l)/2;
    if(!circle(a)&&!circle(b))return Math.max(dx-(a.l+b.l)/2,dz-(a.w+b.w)/2);
    const r=(circle(a)?a:b).l/2,box=circle(a)?b:a;
    return Math.hypot(Math.max(0,dx-box.l/2),Math.max(0,dz-box.w/2))-r;
  }
  function touches(a,b){
    if(!circle(a)&&!circle(b)&&!intersect(a,b,'x','l')&&!intersect(a,b,'z','w'))return false;
    return distance(a,b)<=EPS;
  }
  // Default by product name. Only a nonempty manual category overrides the product name.
  function categories(items,manual){
    const keys=new Map(),names=[];
    const ids=items.map(it=>{
      const name=(manual&&it.category?.trim())||it.name.trim();
      const key=name.normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
      if(!keys.has(key)){keys.set(key,names.length);names.push(name)}
      return keys.get(key);
    });
    return {names,ids};
  }
  function units(items,c,mode,ids,trial){
    const queue=[],totals=new Map();
    for(const [t,it] of items.entries()){
      const opts=allowed(it,c),id=ids[t];
      const limit=mode==='flat'?1:stackLimit(it,c,opts);
      for(let left=it.qty;left>0;){
        const layers=Math.min(left,limit),count=Math.floor(left/layers);
        left-=layers*count;
        const shapes=opts.filter(a=>a.h*layers<=c.h+EPS).map(a=>({...a,pack:it.pack,t,id,layers}));
        const first=shapes[0];
        queue.push({t,id,kg:it.kg*layers,opts:shapes,count});
        const stat=totals.get(id)||{area:0,max:0,count:0};
        stat.area+=area(first)*count;stat.count+=count;stat.max=Math.max(stat.max,area(first));totals.set(id,stat);
      }
    }
    const metric=g=>{const d=g.opts[0];return trial%3===1?Math.max(d.l,d.w):trial%3===2?d.w:d.l*d.w};
    function rank(id){
      const a=totals.get(id);
      return [a.area,a.max,-id,a.count,-a.area,a.count>1?-id:-100-id][trial%6];
    }
    return queue.sort((a,b)=>{
      if(mode==='group'&&a.id!==b.id)return rank(b.id)-rank(a.id)||a.id-b.id;
      return metric(b)-metric(a)||a.t-b.t;
    });
  }
  // Maintain free floor rectangles. Upper pieces always sit on their own matching base.
  function occupy(spaces,b){
    const parts=[];
    for(const a of spaces){
      if(!intersect(a,b,'x','l')||!intersect(a,b,'z','w')){parts.push(a);continue}
      const x=b.x+b.l,z=b.z+b.w;
      if(b.x>a.x+EPS)parts.push({...a,l:b.x-a.x});
      if(x<a.x+a.l-EPS)parts.push({...a,x,l:a.x+a.l-x});
      if(b.z>a.z+EPS)parts.push({...a,w:b.z-a.z});
      if(z<a.z+a.w-EPS)parts.push({...a,z,w:a.z+a.w-z});
    }
    parts.sort((a,b)=>b.l*b.w-a.l*a.w);
    const keep=[];
    for(const p of parts)if(!keep.some(r=>r.x<=p.x+EPS&&r.z<=p.z+EPS&&r.x+r.l>=p.x+p.l-EPS&&r.z+r.w>=p.z+p.w-EPS))keep.push(p);
    return keep;
  }
  // Try a rectangular grid, staggered rows and staggered columns, then compare whole plans.
  // Keep each lane's furthest obstacle so a run of equal cylinders remains cheap.
  function lanes(bin,shape,trial){
    const d=shape.l;
    let set=bin.lanes.get(d);
    if(!set){
      const step=d*[1,.5,Math.sqrt(3)/2][trial%3],last=bin.c.w-d;
      const rows=[];
      for(let i=0;i<=Math.min(1000,Math.floor((last+EPS)/step));i++){
        rows.push({z:i*step,x:0});
      }
      set={rows,checked:0};bin.lanes.set(d,set);
    }
    for(;set.checked<bin.cols.length;set.checked++){
      const a=bin.cols[set.checked],b={...shape};
      for(const row of set.rows){
        b.z=row.z;
        const offset=advance(a,b);
        if(offset!==null)row.x=Math.max(row.x,a.x+Math.max(0,offset));
      }
    }
    return set.rows;
  }
  function findPlace(g,bin,trial,mode,minX){
    let best=null;
    const family=mode==='group'?bin.byType.get(g.id):null;
    function consider(x,z,shape,slack){
      if(x+shape.l>bin.c.l+EPS)return;
      const score=[Number(shape.i>=2),0];
      if(trial%6<3)score.push(x,z,trial%6===1?slack:shape.l);
      else score.push(x+shape.l,slack,z);
      // A candidate already worse with perfect contact can never beat the best.
      if(best&&lex(score,best.score)>=0)return;
      if(family?.length){
        const box={...shape,x,z};
        let near=Infinity;
        for(let i=family.length-1;i>=0;i--){
          const q=family[i];
          if(touches(q,box)){near=0;break}
          near=Math.min(near,Math.max(.001,distance(q,box)));
        }
        score[1]=near;
      }
      if(!best||lex(score,best.score)<0)best={x,z,shape,score};
    }
    for(const shape of g.opts){
      for(const s of bin.spaces){
        const x=Math.max(s.x,minX);
        if(!fits(shape,s)||x+shape.l>s.x+s.l+EPS)continue;
        consider(x,s.z,shape,s.w-shape.w);
      }
      if(circle(shape)){
        for(const row of lanes(bin,shape,trial))consider(Math.max(minX,row.x),row.z,shape,0);
      }
    }
    return best;
  }
  // Connected components are counted on the floor. A corner alone doesn't join two boxes.
  function report(cols){
    const groups=new Map();
    for(const p of cols){
      if(!groups.has(p.id))groups.set(p.id,{id:p.id,types:new Set(),count:0,zones:0,min:Infinity,max:0,parts:[]});
      const group=groups.get(p.id);group.parts.push(p);group.types.add(p.t);group.count+=p.layers;
      group.max=Math.max(group.max,p.x+p.l);group.min=Math.min(group.min,p.x);
    }
    for(const g of groups.values()){
      const rest=new Set(g.parts);
      while(rest.size){
        const seed=rest.values().next().value;rest.delete(seed);g.zones++;
        const found=[seed];
        for(const a of found)for(const b of rest)if(touches(a,b)){found.push(b);rest.delete(b)}
      }
      delete g.parts;
    }
    return [...groups.values()];
  }
  function trialPlan(items,c,mode,family,trial){
    let pending=units(items,c,mode,family.ids,trial);
    const bins=[];
    while(pending.length){
      const bin={cols:[],kg:0,spaces:[{x:0,z:0,l:c.l,w:c.w}],byType:new Map(),lanes:new Map(),c};
      const rejected=[];
      let minX=0,last=-1,end=0;
      for(const g of pending){
        // Six candidates keep complete categories in consecutive depth bands.
        // Six allow infill if isolating all categories would force a split or extra bin.
        if(mode==='group'&&trial<6&&g.id!==last){minX=end;last=g.id}
        // Identical footprints come in runs. Once one no longer fits, defer the rest.
        for(let remaining=g.count;remaining>0;remaining--){
          const pos=bin.kg+g.kg<=c.kg+EPS&&findPlace(g,bin,trial,mode,minX);
          if(!pos){rejected.push({...g,count:remaining});break}
          const col={...pos.shape,x:pos.x,z:pos.z};
          bin.cols.push(col);bin.spaces=occupy(bin.spaces,col);
          if(!bin.byType.has(col.id))bin.byType.set(col.id,[]);
          bin.byType.get(col.id).push(col);
          end=Math.max(end,col.x+col.l);
          bin.kg+=g.kg;
        }
      }
      if(!bin.cols.length)throw Error('没有可行的落地位置，请检查尺寸。');
      // Only use higher levels after testing every remaining column on the floor.
      pending=mode!=='flat'?rejected:rejected.filter(g=>{
        if(g.kg+bin.kg>c.kg+EPS)return true;
        const t=g.t;
        const max=items[t].layers||Infinity;
        const bases=bin.cols.filter(b=>b.t===t).sort(order);
        while(g.count){
          let used=0;
          for(const col of bases){
            if(!g.count||g.kg+bin.kg>c.kg+EPS)break;
            if(col.layers>=max||(col.layers+1)*col.h>c.h+EPS)continue;
            col.layers++;bin.kg+=g.kg;g.count--;used++;
          }
          if(!used)break;
        }
        return g.count>0;
      });
      bin.cols.sort(order);
      bin.end=Math.max(...bin.cols.map(b=>b.x+b.l));
      bin.up=bin.cols.reduce((n,b)=>n+b.layers-1,0);
      bin.turned=bin.cols.reduce((n,b)=>n+(b.i>=2?b.layers:0),0);
      delete bin.spaces;delete bin.lanes;delete bin.byType;delete bin.c;
      if(mode==='group'){
        bin.groups=report(bin.cols);
        bin.zones=bin.groups.reduce((n,g)=>n+g.zones,0);
        bin.overlap=0;
        bin.groups.forEach((g,i)=>{
          for(const b of bin.groups.slice(0,i))if(g.count>1||b.count>1){
            bin.overlap+=Math.max(0,Math.min(g.max,b.max)-Math.max(g.min,b.min));
          }
        });
      }
      bins.push(bin);
    }
    const sum=k=>bins.reduce((n,b)=>n+b[k],0);
    const score=[bins.length];
    if(mode==='flat')score.push(sum('up'));
    if(mode==='group')score.push(sum('zones'),sum('overlap'));
    score.push(sum('turned'),sum('end'),bins.at(-1).end);
    return {bins,score,mode,c,items,groupNames:family.names};
  }
  // Only insert space on the length axis. A common gap is bounded by the longest occupied chain.
  function prepareSpacing(cols,c){
    // Rectangular bases only depend on the frontmost neighbour in each transverse strip.
    // Use a sparse frontier to avoid an all-pairs graph for large orders.
    const curved=cols.some(circle),frontier=new Map(),lastInLane=new Map();
    const predecessors=cols.map((b,i)=>{
      const rows=[];
      if(curved){
        // A later identical footprint in the same lane dominates its predecessors.
        for(const j of lastInLane.values())if(intersect(cols[j],b,'z','w'))rows.push([j,advance(cols[j],b)]);
        lastInLane.set([b.pack,b.z,b.l,b.w].join('|'),i);
      }else{
        const end=b.z+b.w,seen=new Set();
        for(const [z,seg] of frontier){
          if(seg.end<=b.z+EPS||z>=end-EPS)continue;
          const j=seg.i;
          if(!seen.has(j)){rows.push([j,cols[j].l]);seen.add(j)}
          frontier.delete(z);
          if(z<b.z-EPS)frontier.set(z,{i:j,end:b.z});
          if(seg.end>end+EPS)frontier.set(end,seg);
        }
        frontier.set(b.z,{i,end});
      }
      return rows;
    });
    const active=predecessors.some(p=>p.length);
    function spread(gap){
      const xs=[];
      for(let i=0;i<cols.length;i++){
        let x=cols[i].x;
        for(const [j,offset] of predecessors[i])x=Math.max(x,xs[j]+Math.max(0,offset+gap));
        if(x+cols[i].l>c.l+EPS)return null;
        xs.push(x);
      }
      return xs;
    }
    let low=0,high=active?301:1;
    while(low+1<high){const mid=Math.floor((low+high)/2);if(spread(mid/10))low=mid;else high=mid}
    return {max:low/10,spread};
  }
  function plan(input,c,mode,manual=false){
    if(!['normal','group','flat'].includes(mode))throw Error('未知模式');
    const items=input.map(specification);
    validate(items,c);
    const family=categories(items,mode==='group'&&manual);
    let best=null;
    for(let t=0;t<(mode==='group'?12:6);t++){
      const attempt=trialPlan(items,c,mode,family,t);
      if(!best||lex(attempt.score,best.score)<0)best=attempt;
    }
    for(const b of best.bins)if(mode==='flat')b.spacing=prepareSpacing(b.cols,c);
    return best;
  }
  // Flat-mode playback prefers lower layers. Finish a rear stack first when a later
  // floor piece would otherwise obstruct straight entry at the stack's height.
  function sequence(cols,mode){
    const list=[];
    for(const b of cols)for(let k=0;k<b.layers;k++)list.push({...b,y:b.h*k,k});
    list.sort((a,b)=>a.x-b.x||a.l-b.l||a.k-b.k||a.z-b.z);
    if(mode!=='flat'||list.length===cols.length)return list;
    if(cols.every(b=>b.h===cols[0].h))return list.sort((a,b)=>a.k-b.k||order(a,b));
    const after=list.map(()=>[]),pending=list.map(()=>0),ready=[],out=[];
    for(const [i,b] of list.entries()){
      for(let j=0;j<i;j++){
        const a=list[j];
        if(!intersect(a,b,'z','w'))continue;
        const support=a.x===b.x&&a.z===b.z&&a.k+1===b.k;
        if(!support&&!intersect(a,b,'y','h'))continue;
        after[j].push(i);pending[i]++;
      }
      if(!pending[i])ready.push(i);
    }
    while(ready.length){
      ready.sort((i,j)=>list[j].k-list[i].k||j-i);
      const i=ready.pop();out.push(list[i]);
      for(const j of after[i])if(!--pending[j])ready.push(j);
    }
    return out;
  }
  function view(plan,index,ratio=0){
    const {c,items,mode}=plan,bin=plan.bins[index];
    const max=bin.spacing?.max||0;
    const gap=Math.round(max*Math.max(0,Math.min(ratio,1))*10)/10;
    const xs=bin.spacing?.spread(gap);
    const cols=bin.cols.map((b,i)=>({...b,x:xs?xs[i]:b.x})).sort(order);
    const pieces=sequence(cols,mode);
    pieces.forEach((b,i)=>b.num=i+1);
    // The most doorward face can belong to an earlier piece, especially during flat playback.
    const progress=[{end:0,spare:c.l,volume:0,area:0,kg:0,floor:0,front:null}];
    for(const p of pieces){
      const a=progress.at(-1),end=Math.max(a.end,p.x+p.l),f=area(p);
      progress.push({end,spare:Math.max(0,c.l-end),volume:a.volume+f*p.h/1e6,
        area:a.area+(p.k?0:f/(c.l*c.w)),kg:a.kg+items[p.t].kg,
        floor:a.floor+(p.k?0:1),front:p.x+p.l>a.end?p:a.front});
    }
    const full=progress.at(-1);
    return {mode,c,items,index,cols,pieces,groups:bin.groups,progress,...full,gap,max,
      occupied:full.volume*1e6/(c.l*c.w*c.h),depth0:bin.end};
  }
  function cabin(id){const [l,w,h,kg]=cabins[id];return {l,w,h,doorW:w,doorH:h,kg,id}}
  return {cabin,cabins,defaults,plan,view,allowed,packs,specification,report,advance,stackLimit};
})();
export { LoadEngine };

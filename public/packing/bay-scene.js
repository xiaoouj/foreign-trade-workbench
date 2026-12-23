import { LoadEngine } from './layout-engine.js?v=20261222load1';
/* Orthographic projection of physical coordinates. Positive X points to the doors. */
const freightColors=['#0D9C90','#E0A039','#EB7857','#5082DF','#9873D2','#1899C8','#B2993D','#B96199','#64A052','#7566D2','#42758C','#BD6642'];
function tint(hex,amount){
  const n=parseInt(hex.slice(1),16),e=amount<0?0:255,a=Math.abs(amount);
  return 'rgb('+[16,8,0].map(i=>Math.round((n>>i&255)*(1-a)+e*a)).join(',')+')';
}
class BayScene{
  constructor(canvas,tooltip,layout=null){
    this.el=canvas;this.ctx=canvas.getContext('2d');this.tip=tooltip;
    this.mode='orbit';this.yaw=.225;this.pitch=.54;this.zoom=1;this.focus=null;this.hover=null;
    this.automatic=true;this.frame=0;this.faces=[];this.clip=0;this.dx=0;this.dy=0;
    this.layout=layout;
    if(layout){this.automatic=false;return}
    new ResizeObserver(()=>this.schedule()).observe(canvas);
    canvas.addEventListener('pointerdown',e=>{
      if(e.button!==0&&e.button!==2)return;
      this.down={x:e.clientX,y:e.clientY,yaw:this.yaw,pitch:this.pitch,pan:e.shiftKey||e.button===2,dx:this.dx,dy:this.dy,drag:false};
      this.stopTip();canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove',e=>{
      const d=this.down;
      if(!d){if(e.pointerType==='mouse')this.inspect(e);return}
      const x=e.clientX-d.x,y=e.clientY-d.y;
      if(!d.drag&&Math.hypot(x,y)<4)return;
      d.drag=true;
      if(d.pan){this.dx=d.dx+x;this.dy=d.dy+y}
      else this.rotate(d.yaw-x*.006,d.pitch+y*.0065);
      this.schedule();
    });
    canvas.addEventListener('pointerup',e=>{if(this.down&&!this.down.drag)this.inspect(e);this.down=null});
    canvas.addEventListener('pointercancel',()=>{this.down=null;this.stopTip()});
    canvas.addEventListener('lostpointercapture',()=>this.down=null);
    canvas.addEventListener('pointerleave',()=>{if(!this.down)this.stopTip()});
    canvas.addEventListener('contextmenu',e=>e.preventDefault());
    canvas.addEventListener('wheel',e=>{if(!e.deltaY||e.ctrlKey)return;e.preventDefault();this.magnify(e.deltaY<0?1.1:1/1.1)},{passive:false});
    canvas.addEventListener('keydown',e=>{
      if(e.key==='Home')this.camera('orbit');
      else if(e.key==='+'||e.key==='=')this.magnify(1.15);
      else if(e.key==='-')this.magnify(1/1.15);
      else if(e.key.startsWith('Arrow'))this.rotate(this.yaw+(e.key==='ArrowLeft'?.11:e.key==='ArrowRight'?-.11:0),this.pitch+(e.key==='ArrowUp'?.09:e.key==='ArrowDown'?-.09:0));
      else return;
      e.preventDefault();this.schedule();
    });
  }
  camera(name){
    this.automatic=name==='orbit';this.mode=name;this.yaw=name==='orbit'?.225:0;
    this.pitch=name==='top'?Math.PI/2:name==='side'?0:.54;
    this.zoom=1;this.dx=0;this.dy=0;this.stopTip();this.schedule();this.onCamera?.(name);
  }
  rotate(yaw,pitch){
    this.automatic=false;this.mode='orbit';this.yaw=yaw;this.pitch=Math.max(.035,Math.min(1.56,pitch));
    this.onCamera?.('orbit');
  }
  magnify(r){this.stopTip();this.zoom=Math.max(.65,Math.min(3.25,this.zoom*r));this.schedule()}
  setData(data){this.data=data;this.clip=data.pieces.length;this.stopTip();this.focus=null;this.schedule()}
  show(n){this.clip=n;this.stopTip();this.schedule()}
  mark(filter){this.focus=filter;this.stopTip();this.schedule()}
  stopTip(){this.tip.hidden=true;if(this.hover){this.hover=null;this.schedule()}}
  inspect(e){
    const bounds=this.el.getBoundingClientRect(),x=e.clientX-bounds.left,y=e.clientY-bounds.top;
    const ctx=this.ctx;
    let hit;
    ctx.save();ctx.resetTransform();
    for(let i=this.faces.length-1;i>=0;i--){
      const f=this.faces[i];
      if(ctx.isPointInPath(f.path,x,y)){hit=f.p;break}
    }
    ctx.restore();
    if(!hit){this.stopTip();return}
    const it=this.data.items[hit.t];
    const size=(hit.pack==='cylinder'?'Ø '+hit.l:hit.l+' × '+hit.w)+' × '+hit.h;
    this.tip.textContent='#'+hit.num+'  '+it.name+'  ·  '+LoadEngine.packs[hit.pack]+String.fromCharCode(10)+
      size+' cm   ·   '+it.kg+' kg'+String.fromCharCode(10)+
      (this.data.legacy?'底部高度 '+hit.y+' cm':hit.k?'第 '+(hit.k+1)+' 层':'落地')+'   ·   距柜内端 '+(hit.x/100).toFixed(2)+' m';
    this.tip.hidden=false;
    this.tip.style.left=Math.max(5,Math.min(x+14,bounds.width-this.tip.offsetWidth-5))+'px';
    this.tip.style.top=Math.max(5,y>this.tip.offsetHeight+15?y-this.tip.offsetHeight-10:y+12)+'px';
    if(this.hover!==hit){this.hover=hit;this.schedule()}
  }
  schedule(){if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint()})}
  // Compare only footprints sharing a projected horizontal interval. On the same ray,
  // disjoint convex bases have an unambiguous front/back order, including staggered drums.
  inDepth(pieces,sin,cos){
    const stacks=new Map();
    for(const p of pieces){
      const key=p.x+'|'+p.z;
      if(!stacks.has(key))stacks.set(key,[]);
      stacks.get(key).push(p);
    }
    // Axis-aligned views have a single depth axis and need no overlapping-pair graph.
    if(Math.abs(sin)<1e-9||Math.abs(cos)<1e-9){
      const depth=stack=>{const a=stack[0];return (a.x+a.l/2)*sin+(a.z+a.w/2)*cos};
      return [...stacks.values()].sort((a,b)=>depth(a)-depth(b)).flat();
    }
    const groups=[...stacks.values()].map(stack=>{
      const a=stack[0],cx=a.x+a.l/2,cz=a.z+a.w/2;
      const center=cx*cos-cz*sin,depth=cx*sin+cz*cos;
      const round=a.pack==='cylinder';
      const half=round?a.l/2:(a.l*Math.abs(cos)+a.w*Math.abs(sin))/2;
      return {a,stack,round,depth,left:center-half,right:center+half,count:0,edges:[]};
    });
    function depthAt(g,u){
      if(g.round||Math.abs(sin)<1e-8||Math.abs(cos)<1e-8)return g.depth;
      const a=g.a;
      const x0=(a.x-u*cos)/sin,x1=x0+a.l/sin;
      const z0=(a.z+u*sin)/cos,z1=z0+a.w/cos;
      const lo=Math.max(Math.min(x0,x1),Math.min(z0,z1)),hi=Math.min(Math.max(x0,x1),Math.max(z0,z1));
      return (lo+hi)/2;
    }
    groups.sort((a,b)=>a.left-b.left);
    for(let i=0;i<groups.length;i++){
      const a=groups[i];
      for(let j=i+1;j<groups.length;j++){
        const b=groups[j];if(b.left>=a.right-1e-7)break;
        const u=(b.left+Math.min(a.right,b.right))/2;
        const [prev,next]=depthAt(a,u)<depthAt(b,u)?[a,b]:[b,a];
        prev.edges.push(next);next.count++;
      }
    }
    const queue=groups.filter(g=>!g.count),out=[];
    for(const g of queue){
      out.push(...g.stack);
      for(const q of g.edges)if(!--q.count)queue.push(q);
    }
    return out.length===pieces.length?out:groups.sort((a,b)=>a.depth-b.depth).flatMap(g=>g.stack);
  }
  paint(){
    if(!this.data)return;
    const {c,pieces}=this.data,ctx=this.ctx,cv=this.el,ww=cv.clientWidth,hh=cv.clientHeight;
    if(!ww||!hh)return;
    const layout=this.layout;
    const dpr=layout?.dpr||Math.min(2,window.devicePixelRatio||1);
    if(cv.width!==Math.round(ww*dpr)||cv.height!==Math.round(hh*dpr)){cv.width=Math.round(ww*dpr);cv.height=Math.round(hh*dpr)}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,ww,hh);
    const shallow=ww>560&&hh<360;
    if(this.automatic){
      this.yaw=shallow?.09:.225;this.pitch=shallow?.35:.54;
    }
    const {l:L,w:W,h:H}=c,ca=Math.cos(this.yaw),sa=Math.sin(this.yaw),cp=Math.cos(this.pitch),sp=Math.sin(this.pitch);
    const fitX=L*Math.abs(ca)+W*Math.abs(sa),fitY=H*cp+(L*Math.abs(sa)+W*Math.abs(ca))*sp;
    const cornersClear=(hh-56)*fitX/fitY<ww-335;
    const reserve=shallow?(cornersClear?56:86):ww<520?87:106;
    const s=layout?Math.min((ww-2*layout.padX)/fitX,(hh-2*layout.padY)/fitY):this.zoom*Math.min((ww-(ww<520?30:86))/fitX,Math.max(20,hh-reserve)/fitY);
    this.dx=Math.max(-ww*.65,Math.min(ww*.65,this.dx));this.dy=Math.max(-hh*.65,Math.min(hh*.65,this.dy));
    const midX=ww/2+this.dx,midY=hh/2+this.dy-(layout?0:reserve===56?17:4);
    const P=(x,z,y=0)=>[midX+s*((x-L/2)*ca-(z-W/2)*sa),midY+s*((x-L/2)*sa*sp+(z-W/2)*ca*sp-(y-H/2)*cp)];
    ctx.lineJoin='round';ctx.lineCap='round';
    function path(p){
      const a=new Path2D();
      a.moveTo(...p[0]);for(const v of p.slice(1))a.lineTo(...v);return a;
    }
    function poly(points,fill,edge,width=1){
      const p=path(points);p.closePath();ctx.fillStyle=fill;ctx.fill(p);
      if(edge){ctx.strokeStyle=edge;ctx.lineWidth=width;ctx.stroke(p)}
      return p;
    }
    function line(pts,color,n=1,dash=[]){
      ctx.strokeStyle=color;ctx.lineWidth=n;ctx.setLineDash(dash);ctx.stroke(path(pts));ctx.setLineDash([]);
    }
    function rect(x,z,y,l,w){return [P(x,z,y),P(x+l,z,y),P(x+l,z+w,y),P(x,z+w,y)]}
    const ground=rect(0,0,0,L,W),roof=rect(0,0,H,L,W),metal='#8499b5',faint='#c0cfdf';
    ctx.save();ctx.shadowColor='#536f9930';ctx.shadowBlur=20;ctx.shadowOffsetY=10;
    poly(ground,'#e2eaf4',metal);ctx.restore();
    if(cp>.01){
      const lower=rect(0,0,-6,L,W);
      for(const i of [ca>0?2:0,sa>0?1:3]){
        const j=(i+1)%4;poly([ground[i],ground[j],lower[j],lower[i]],'#9eb2c8',metal,.7)
      }
    }
    for(let x=100;x<L;x+=100)line([P(x,0),P(x,W)],'#b4c6dc',.85);
    for(let z=100;z<W;z+=100)line([P(0,z),P(L,z)],'#b4c6dc',.85);
    const zFar=ca>=0?0:W,zNear=W-zFar,xFar=sa>=0?0:L,xNear=L-xFar;
    if(cp>.01){
      poly([P(0,zFar),P(L,zFar),P(L,zFar,H),P(0,zFar,H)],'#e7eef79c',faint);
      if(xFar===0)poly([P(0,0),P(0,W),P(0,W,H),P(0,0,H)],'#dbe5f5b3',faint);
      for(let x=40;x<L;x+=40)line([P(x,zFar,6),P(x,zFar,H-4)],'#98afca26',1);
      for(const z of [zNear,zFar])line([P(xFar,z),P(xFar,z,H)],metal,1.4);
      line([P(xNear,zFar),P(xNear,zFar,H)],metal,1.35);
      line([P(0,zFar,H),P(L,zFar,H)],metal,1.45);
    }
    const limited=pieces.slice(0,this.clip),current=limited.at(-1);
    this.faces=[];
    const {end,spare,front}=layout?this.data:this.data.progress[this.clip];
    if(sp>.01&&spare>0){
      poly(rect(end,0,0,spare,W),'#16aa9c14');
      if(front)line([P(end,0),P(end,W)],'#068f87',1.6,[5,4]);
    }
    for(const p of limited)if(!p.y&&sp>.05&&p.pack!=='cylinder')poly(rect(p.x,p.z,0,p.l+2,p.w+2),'#18344f16');
    const sorted=this.inDepth(limited,sa,ca);
    for(const p of sorted){
      const {x,z,y,l,w,h,t}=p, bright=this.hover?this.hover===p:this.focus?this.focus(p):false;
      const dim=this.focus&&!this.focus(p)&&this.hover!==p;
      const active=this.clip!==pieces.length&&p===current;
      const base=dim?'#c1cedd':freightColors[t%freightColors.length];
      const tone=n=>tint(base,n);
      const edge=dim?'#eef3f7':active?'#102d50':bright?'#0f3768':'#f7fbffce';
      const thick=active||bright?1.9:ww<500?.62:.9;
      const vx=sa>=0?x+l:x,vz=ca>=0?z+w:z,top=y+h;
      const face=(points,col)=>{const shape=poly(points,col,edge,thick);this.faces.push({p,path:shape});return shape};
      if(p.pack==='cylinder'){
        // The visible wall is bounded by the tangent generatrices and two projected semicircles.
        const r=l*s/2,ry=r*sp,[cx,by]=P(x+l/2,z+w/2,y),ty=by-h*s*cp;
        const drum=(path,fill)=>{
          ctx.fillStyle=fill;ctx.fill(path);ctx.strokeStyle=edge;ctx.lineWidth=thick;ctx.stroke(path);
          this.faces.push({p,path});
        };
        if(cp>.001){
          const body=new Path2D();
          body.moveTo(cx-r,ty);body.lineTo(cx-r,by);
          body.ellipse(cx,by,r,ry,0,Math.PI,0,true);
          body.lineTo(cx+r,ty);body.ellipse(cx,ty,r,ry,0,0,Math.PI);body.closePath();
          const coat=ctx.createLinearGradient(cx-r,ty,cx+r,ty);
          for(const [at,v] of [[0,-.24],[.11,-.07],[.36,.22],[.62,.03],[.92,-.2],[1,-.31]])coat.addColorStop(at,tone(v+(bright?.08:0)));
          drum(body,coat);
          if(!dim&&r>5&&(by-ty)>15){
            for(const f of [.12,.88]){
              ctx.beginPath();ctx.ellipse(cx,ty+f*(by-ty),r,ry,0,0,Math.PI);
              ctx.strokeStyle=tone(-.18);ctx.lineWidth=1.6;ctx.stroke();
              ctx.beginPath();ctx.ellipse(cx,ty+f*(by-ty)-1,r,ry,0,0,Math.PI);
              ctx.strokeStyle=tone(.45);ctx.lineWidth=.9;ctx.stroke();
            }
          }
        }
        if(sp>.001){
          const lid=new Path2D();lid.ellipse(cx,ty,r,ry,0,0,Math.PI*2);drum(lid,tone(bright?.55:.31));
          if(ry>4&&r>7){
            ctx.beginPath();ctx.ellipse(cx,ty,.84*r,.84*ry,0,0,Math.PI*2);ctx.lineWidth=.9;ctx.strokeStyle=tone(.04);ctx.stroke();
          }
        }
        continue;
      }
      const wood=p.pack==='wood',pallet=p.pack==='pallet';
      function packaging(start,finish,width){
        const dx=finish[0]-start[0],dy=finish[1]-start[1],height=cp*s*h;
        const at=(f,v)=>[start[0]+dx*f,start[1]+dy*f-height*v];
        if(dim||Math.abs(dx)<9||height<7)return;
        const rail=(a,b,lo,hi,fill)=>poly([at(a,lo),at(b,lo),at(b,hi),at(a,hi)],fill);
        if(pallet){
          const loft=Math.min(.26,14/h);
          rail(0,1,0,loft,'#775635');
          for(const f of [0,.45,.89])rail(f,f+.11,0,loft,'#c7965e');
          for(const v of [0,loft*.76])rail(0,1,v,v+loft*.24,'#f3ce98');
          for(const f of [.16,.81])rail(f,f+.03,loft,1,tone(-.34));
          if(height>18)for(const k of [.32,.64])line([at(0,k),at(1,k)],tone(.34),.9);
        }else if(wood){
          const n=Math.min(18,Math.max(2,Math.round(width/22)));
          for(let i=1;i<n;i++)line([at(i/n,0),at(i/n,1)],tone(-.21),.75);
          const railWidth=Math.min(.09,7/width),rim=Math.min(.13,7/h);
          for(const f of [0,1-railWidth])rail(f,f+railWidth,0,1,tone(.4));
          for(const v of [0,1-rim])rail(0,1,v,v+rim,tone(.4));
          const sections=width/h>1.5?2:1;
          for(let i=0;i<sections;i++){
            const a=(i/sections)+railWidth,b=((i+1)/sections)-railWidth;
            const pts=[at(a,i?1-rim:rim),at(b,i?rim:1-rim)];
            line(pts,tone(-.15),Math.max(1.5,Math.min(9,height*.075)));
            line(pts,tone(.3),Math.max(1,Math.min(6,height*.055)));
          }
          for(const f of [.12,.86])rail(f,f+.02,0,1,tone(-.35));
        }
      }
      if(Math.abs(sa)*cp>.001)face([P(vx,z,y),P(vx,z+w,y),P(vx,z+w,top),P(vx,z,top)],tone(bright?-.10:-.24));
      if((wood||pallet)&&Math.abs(sa)*cp>.001)packaging(P(vx,z,y),P(vx,z+w,y),w);
      if(Math.abs(ca)*cp>.001){
        const longFace=[P(x,vz,y),P(x+l,vz,y),P(x+l,vz,top),P(x,vz,top)];
        face(longFace,tone(bright?.14:-.015));
        if(wood||pallet)packaging(P(x,vz,y),P(x+l,vz,y),l);
        else if(!dim&&h*s*cp>35&&l*s*Math.abs(ca)>12){
          for(const dy of [h*.09,h*.91])line([P(x+2,vz,y+dy),P(x+l-2,vz,y+dy)],tone(-.14),1);
          for(const dx of [l*.11,l*.89])line([P(x+dx,vz,y+2),P(x+dx,vz,top-2)],tone(.18),Math.max(.95,Math.min(2.6,l*s*.03)));
          if(l*s*Math.abs(ca)>46&&h*s*cp>40){
            const labelX=x+l*.2;
            poly([P(labelX,vz,y+h*.76),P(labelX+l*.14,vz,y+h*.76),P(labelX+l*.14,vz,y+h*.61),P(labelX,vz,y+h*.61)],tone(.87));
            for(let u=0;u<3;u++)line([P(labelX+l*.02,vz,y+h*(.73-u*.04)),P(labelX+l*(u===2?.07:.12),vz,y+h*(.73-u*.04))],tone(-.14),.7);
          }
        }
      }
      if(sp>.001){
        face(rect(x,z,top,l,w),tone(bright?.45:.29));
        if(!dim&&Math.min(l,w)*s>15&&sp>.28){
          if(wood)for(let i=1;i<6;i++)line([P(x,z+i*w/6,top),P(x+l,z+i*w/6,top)],tone(.12),.9);
          if(pallet)for(const f of [.17,.82])line([P(x,z+w*f,top),P(x+l,z+w*f,top)],tone(-.21),2);
          for(const dx of (pallet?[l*.17,l*.82]:[l*.12,l*.87]))line([P(x+dx,z,top),P(x+dx,z+w,top)],tone(wood||pallet?-.31:.53),Math.min(3,Math.max(.85,l*s*.026)));
          if(!layout&&p.layers>1&&p.k>0&&sp>.9&&l*s>27&&w*s>15){
            const mid=P(x+l/2,z+w/2,top);
            ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#193054';ctx.font='600 11px system-ui';ctx.fillText('×'+(p.k+1),...mid)
          }
        }
      }
    }
    if(cp>.02){
      line([P(0,zNear,H),P(L,zNear,H)],'#8197b699',1,[5,4]);
      line([P(0,0,H),P(0,W,H)],'#7e96b7',1.3);
      line([P(xNear,zNear),P(xNear,zNear,H)],'#7891b5ae',1.25);
    }
    if(sa>=-.001){
      line([P(L,zFar),P(L,zFar,H),P(L,zNear,H),P(L,zNear)],'#305c9f',2.1);
      line([P(L,0),P(L,W)],'#305c9f',1.7);
      for(const z of [0,W])for(const y of [0,H]){
        const [a,b]=P(L,z,y);ctx.fillStyle='#305c9f';ctx.fillRect(a-2.1,b-2.1,4.2,4.2)
      }
    }
    if(layout){
      if(cp>.99&&sp<.01&&spare>.01){
        poly([P(end,zNear),P(L,zNear),P(L,zNear,H),P(end,zNear,H)],'#16aa9c14');
        line([P(end,zNear),P(end,zNear,H)],'#068f87',1.1,[4,4]);
      }
      if(sp>.999)line([ground[0],ground[1],ground[2],ground[3],ground[0]],metal,1.3);
      this.project=P;this.scale=s;
      return;
    }
    // Project the two reference planes onto a dimension line below the model.
    // When the length axis disappears / pans out, use an end-to-door scale pinned to the canvas.
    const back=P(0,zNear),door=P(L,zNear),last=P(end,zNear);
    const screenMode=Math.abs(ca)<.46||Math.abs(door[0]-back[0])<ww*.42||
      [back,door].some(([x,y])=>x<12||x>ww-12||y>hh-37||y<12);
    const dir=ca>=0?1:-1,margin=ww<500?17:42;
    const xb=screenMode?(dir>0?margin:ww-margin):back[0];
    const xd=screenMode?(dir>0?ww-margin:margin):door[0];
    const xe=xb+(xd-xb)*end/L,span=Math.abs(xd-xe);
    const ry=screenMode?hh-24:Math.min(hh-23,Math.max(back[1],door[1])+32);
    const ink='#00786f',idle='#849ab4';
    ctx.save();
    if(screenMode){
      ctx.fillStyle='#f5f9fef2';ctx.fillRect(0,hh-47,ww,47);
    }else{
      for(const [x,y] of [last,door]){
        line([[x,y+2],[x,ry+7]],ink,1.1,[3,3]);
        ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fillStyle=ink;ctx.fill();
        ctx.strokeStyle='#fff';ctx.lineWidth=1;ctx.stroke();
      }
    }
    line([[xb,ry],[xe,ry]],'#abbdd0',1.2);
    line([[xe,ry],[xd,ry]],ink,2);
    const px=Math.abs(xd-xb)/L,unit=px*10>5?10:px*25>5?25:Math.max(50,Math.ceil(L/5000)*50);
    for(let cm=unit;cm<L-.01;cm+=unit){
      const x=xd-dir*px*cm,a=cm%100===0?6:cm%50===0?4:2.5;
      line([[x,ry-a],[x,ry]],cm<spare?ink:idle,cm%100===0?1.4:.8);
    }
    line([[xb,ry-6],[xb,ry+6]],idle);
    for(const x of [xe,xd])line([[x,ry-8],[x,ry+8]],ink,1.9);
    if(span>19)for(const [x,d] of [[xe,dir],[xd,-dir]])poly([[x,ry],[x+d*7,ry-3.8],[x+d*7,ry+3.8]],ink);
    const tag=this.el.parentElement.querySelector('output');
    const tw=tag.offsetWidth||120;
    let tx=span>tw+26?(xe+xd)/2:xe-dir*(tw/2+12);
    tx=Math.max(tw/2+6,Math.min(ww-6-tw/2,tx));
    tag.style.left=tx+'px';tag.style.top=ry+'px';
    const direction=dir===1?'柜内端  →':'←  柜内端';
    const label=screenMode?(dir===1?'柜内端 → 柜门':'柜门 ← 柜内端'):direction;
    ctx.font='500 12px "Microsoft YaHei UI",system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
    const lw=ctx.measureText(label).width+14,bx=xb+dir*lw*.55;
    if(Math.abs(bx-tx)>(lw+tw)*.5+10&&Math.abs(xb-xe)>lw+12){
      ctx.fillStyle='#f4f8fc';ctx.fillRect(bx-lw/2,ry-10,lw,20);ctx.fillStyle='#5f7691';ctx.fillText(label,bx,ry);
    }
    ctx.restore();
  }
}

export { BayScene, freightColors, tint };

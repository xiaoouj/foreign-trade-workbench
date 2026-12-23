import {encode,decode} from './plan-codec.js?v=20261222load1';
const endpoint='/api/packing-plans';
const $=k=>document.getElementById(k);
const empty=()=>({orderId:'',quoteId:''});
const kind=a=>a.orderId?'order':a.quoteId?'quote':'standalone';
const same=(a,b)=>(a.orderId||'')===(b.orderId||'')&&(a.quoteId||'')===(b.quoteId||'');
const optionLabel={order:'订单',quote:'报价单',standalone:'独立方案'};
const embedded=window.parent!==window;
const date=n=>new Date(n).toLocaleString('zh-CN',{hour12:false});
async function request(path,opts={}){
  let response;
  if(embedded&&typeof window.parent.api==='function'){
    response=await window.parent.api(path,opts);
  }else{
    const token=localStorage.getItem('ftw_token');
    response=await fetch(path,{credentials:'same-origin',...opts,
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}});
  }
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data)throw Error(response.status===401?'请先登录工作台。':data?.error||'无法读取方案，请稍后重试。');
  return data;
}
export function planStore({toast,open,onSaved}){
  let link=empty(),docs={order:[],quote:[]},records=[],destination=null,snapshot=null,version=0,historySeq=0,saving=false;
  const form=$('saveDialog'),history=$('recordsDialog'),fail=$('saveFail');
  const selectedDoc=(a)=>docs[kind(a)]?.find(d=>d.id===(a.orderId||a.quoteId));
  const subtitle=a=>selectedDoc(a)?.text||(kind(a)==='standalone'?'独立方案':'单据不可用');
  function setLink(next){
    link={...empty(),...next};
    const key=kind(link);
    $('context').hidden=key==='standalone';
    $('scope').textContent=optionLabel[key]+' · '+subtitle(link);
  }
  async function getDocs(seq){
    const data=await request(endpoint+'/sources');
    if(seq!==version)return false;
    const normalize=(list,k)=>list.map(r=>({id:String(r.id),number:r[k]||'未填单号',
      text:[r[k]||'未填单号',r.clientName,r.projectName].filter(Boolean).join(' · ')}));
    docs={order:normalize(data.orders,'orderNo'),quote:normalize(data.quotes,'quoteNo')};
    setLink(link);
    return true;
  }
  function pick(){
    const k=$('linkMode').value,id=$('source').value;
    return {orderId:k==='order'?id:'',quoteId:k==='quote'?id:''};
  }
  function update(){
    const key=$('linkMode').value,standalone=key==='standalone';
    const chosen=selectedDoc(pick());
    $('linkChooser').hidden=standalone;
    $('docKind').textContent='选择'+optionLabel[key];
    $('planName').placeholder=standalone?'填写方案名称':chosen?chosen.number+' 装柜方案':'留空则按单号命名';
    $('planName').required=standalone;
    $('confirmSave').disabled=saving||(!standalone&&!chosen);
  }
  function fill(initial){
    const key=$('linkMode').value,select=$('source'),q=$('sourceSearch').value.trim().toLowerCase();
    const list=(docs[key]||[]).filter(a=>a.text.toLowerCase().includes(q));
    select.replaceChildren(new Option(list.length?'请选择'+optionLabel[key]:'没有匹配的单据',''));
    for(const a of list)select.add(new Option(a.text,a.id));
    select.value=initial||'';
    if(select.selectedIndex<0)select.selectedIndex=0;
    update();
  }
  $('linkMode').onchange=()=>{$('sourceSearch').value='';fail.textContent='';fill('')};
  $('sourceSearch').oninput=()=>fill($('source').value);
  $('source').onchange=()=>{fail.textContent='';update()};
  function busy(flag){
    saving=flag;
    for(const el of form.querySelectorAll('button,input,select'))el.disabled=flag;
    $('confirmSave').textContent=flag?'正在保存…':'保存方案';update();
  }
  form.oncancel=ev=>{if(saving)ev.preventDefault()};
  form.onclose=()=>{snapshot=null};
  async function save(current){
    if(saving||form.open||!current)return;
    const seq=++version;
    snapshot=current;destination={...link};
    $('planName').value=current.settings.title||'';
    $('saveDescription').textContent='共 '+current.bins.length+' 柜 · '+current.bins.reduce((n,b)=>n+b.pieces.length,0)+' 件。保存完整排布，每次新增一份记录。';
    $('linkMode').value=kind(destination);$('sourceSearch').value='';
    docs={order:[],quote:[]};fail.textContent='';fill('');
    $('linkMode').disabled=true;$('confirmSave').disabled=true;
    $('source').disabled=true;form.showModal();$('planName').select();
    try{
      if(!await getDocs(seq)||!form.open)return;
      fill(destination.orderId||destination.quoteId);
      if(!same(destination,pick()))fail.textContent='原单据已不可用，请重新选择或改为独立保存。';
    }catch(err){
      if(seq!==version)return;
      fail.textContent='未能加载关联单据。'+err.message;
    }finally{
      if(seq===version){$('linkMode').disabled=$('source').disabled=false;update()}
    }
  }
  $('saveForm').onsubmit=async ev=>{
    ev.preventDefault();
    if(!snapshot||saving||$('confirmSave').disabled)return;
    const selected=pick(),name=$('planName').value.trim();
    if(kind(selected)!==$('linkMode').value){fail.textContent='请选择可用的关联单据。';return}
    if(!name&&kind(selected)==='standalone'){fail.textContent='请填写方案名称。';$('planName').focus();return}
    fail.textContent='';busy(true);
    try{
      const body=JSON.stringify({...selected,name,...encode(snapshot)});
      if(body.length>4*1024*1024)throw Error('方案超过 4 MB，请拆分后再保存。');
      const saved=await request(endpoint,{method:'POST',body});
      if(!saved.id||!same(saved,selected))throw Error('未能确认保存结果，请先查看历史记录。');
      setLink(selected);form.close();onSaved(saved);toast('已保存「'+saved.name+'」');
    }catch(err){fail.textContent='保存失败。'+err.message}
    finally{busy(false)}
  };
  function display(){
    const q=$('recordSearch').value.trim().toLowerCase(),key=$('filterRecord').value;
    const list=$('recordList');list.replaceChildren();
    for(const p of records){
      if(key==='current'?!same(link,p):key!=='all'&&kind(p)!==key)continue;
      const summary=kind(p)==='standalone'?'独立方案':optionLabel[kind(p)]+' · '+subtitle(p);
      if(q&&!(p.name+' '+summary).toLowerCase().includes(q))continue;
      const row=document.createElement('div'),button=document.createElement('button');
      row.className='recordLine';button.className='openRecord';button.dataset.openPlan=p.id;
      const title=document.createElement('strong'),info=document.createElement('span');
      title.textContent=p.name;info.textContent=[summary,p.containerCount+' 柜',date(p.createdAt)].join(' · ');
      button.append(title,info);row.append(button);
      const more=document.createElement('button');more.className='bare';more.textContent='查看全览';
      more.onclick=button.onclick=async()=>{
        const seq=++historySeq;
        more.disabled=button.disabled=true;
        try{
          const raw=await request(endpoint+'/'+encodeURIComponent(p.id));
          if(seq!==historySeq||!history.open)return;
          if(raw.id!==p.id||!same(raw,p))throw Error('关联单据已变更，请刷新记录。');
          const doc=decode(raw);
          history.close();open(doc);
        }catch(err){if(seq===historySeq){info.textContent='无法打开。'+err.message;info.classList.add('errorText')}}
        finally{more.disabled=button.disabled=false}
      };
      row.append(more);list.append(row);
    }
    if(!list.childElementCount)list.textContent=q?'未找到匹配的记录。':'暂无保存的方案。';
  }
  async function showHistory(related=false){
    const seq=++version;++historySeq;records=[];
    $('recordSearch').value='';$('currentFilter').hidden=kind(link)==='standalone';
    $('filterRecord').value=related&&kind(link)!=='standalone'?'current':'all';
    $('recordList').textContent='正在读取装柜记录…';history.showModal();
    try{
      const [data]=await Promise.all([request(endpoint),getDocs(seq).catch(()=>false)]);
      if(seq!==version||!history.open)return;
      records=data.sort((a,b)=>b.createdAt-a.createdAt);display();
    }catch(err){if(seq===version)$('recordList').textContent=err.message}
  }
  $('recordSearch').oninput=$('filterRecord').onchange=()=>{++historySeq;display()};
  $('history').onclick=()=>showHistory();
  $('related').onclick=()=>showHistory(true);
  $('unlink').onclick=()=>setLink(empty());
  async function activate(next){
    if(saving||!next&&document.querySelector('dialog[open]'))return;
    const seq=++version;++historySeq;
    if(next){
      for(const modal of document.querySelectorAll('dialog[open]'))modal.close();
      setLink(next);$('scope').textContent='正在读取关联单据…';
    }
    if(kind(link)==='standalone')return;
    try{await getDocs(seq)}
    catch(err){if(seq===version){$('scope').textContent='关联单据加载失败';toast(err.message)}}
  }
  return {save,activate,setLink,clear:()=>setLink(empty())};
}

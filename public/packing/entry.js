/* Sales workspace entry. Mount once per signed-in user, only when opened. */
const mount=document.getElementById('pkWorkbenchMount');
const section=document.getElementById('view-packing');
const style=document.createElement('style');
style.textContent=`
html[data-scheme] body .app>.content>main:has(>#view-packing.active){padding:0!important;overflow:hidden!important}
#view-packing.active,#view-packing>.calc-page,#pkWorkbenchMount{height:100%;min-height:0;padding:0;margin:0;max-width:none}
#pkWorkbenchMount iframe{border:0;display:block;width:100%;height:100%}
`;
document.head.append(style);
let frame, pending=null, owner, workspace;
const active=()=>section?.classList.contains('active');
const account=()=>window.__ftwNoticeUser?.id;
function theme(){
  if(!workspace)return;
  const root=document.documentElement,css=getComputedStyle(root);
  const vars=Object.fromEntries(['accent-text','action','action-deep','wash','quiet','text','rule','paper','subtle','canvas','edge','negative','positive'].map(key=>[key,css.getPropertyValue('--'+key)]));
  workspace.theme(root.dataset.scheme,vars);
}
function sync(){
  if(!workspace||!active())return;
  theme();
  const target=pending;pending=null;
  workspace.activate(target);
}
function reset(){
  pending=null;workspace=null;frame?.remove();frame=null;owner=null;
}
window.activatePacking=()=>{
  if(!mount||!account())return;
  if(frame&&owner!==account())reset();
  if(frame){sync();return}
  owner=account();
  const child=document.createElement('iframe');
  frame=child;
  child.title='3D 装柜工作区';
  child.onload=()=>{
    if(frame!==child||owner!==account())return;
    workspace=child.contentWindow.packingDesk;
    if(!workspace){reset();mount.textContent='装柜工作区加载失败，请重新进入。';return}
    sync();
  };
  child.src=new URL('./index.html?v=20261222load1',import.meta.url).href;
  mount.replaceChildren(child);
};
function openFor(target){
  pending=target;
  if(active())window.activatePacking();
  else if(typeof window.switchView==='function')window.switchView('packing');
  else location.hash='/packing';
}
window.openPackingForOrder=id=>openFor({orderId:String(id),quoteId:''});
window.openPackingForQuote=id=>openFor({orderId:'',quoteId:String(id)});
document.addEventListener('ftw:session-change',()=>{
  if(!account()||owner&&owner!==account())reset();
  if(account()&&active())window.activatePacking();
});
window.addEventListener('storage',event=>{
  if(event.key==='ftw_token'&&frame){reset();if(active())window.showLogin?.('账号状态已变更，请重新登录');}
});
new MutationObserver(theme).observe(document.documentElement,{attributes:true,attributeFilter:['data-scheme','data-accent','data-mode','style']});
if(section)new MutationObserver(()=>{if(!active())workspace?.pause()}).observe(section,{attributes:true,attributeFilter:['class']});
if(active())window.activatePacking();

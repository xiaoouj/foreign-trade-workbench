// Editable, fixed-choice and free-text suggestion fields share one popup.
// Native selects keep their own value, selectedIndex, validation and event listeners.
(() => {
  'use strict';
  const states = new WeakMap();
  let current = null;
  let uid = 0;
  const itemDisabled = o => o.matches(':disabled') || !!o.closest('optgroup[disabled]');
  const isSingle = el => el instanceof HTMLSelectElement && !el.multiple && el.size <= 1;
  const caption = el => el.getAttribute('aria-label') || el.labels?.[0]?.textContent?.trim()
    || el.closest('.field')?.querySelector('label')?.textContent?.trim() || el.title || '选择选项';

  // Keep client identifiers out of option values and form submissions.
  function optionLabel(option, client, codeFirst = false) {
    const code = window.FTWClientCode?.label(client);
    if (!code || option.text.includes(code)) return option.text;
    return codeFirst ? code + ' · ' + option.text : option.text + ' · ' + code;
  }
  function selectedLabel(option) {
    if (!option) return '';
    const id = option.dataset.clientId;
    const client = id && typeof clients !== 'undefined' ? clients.find(c => String(c.id) === id) : null;
    return optionLabel(option, client);
  }
  window.ftwSelectedLabel = selectedLabel;

  function sync(st) {
    if (st.kind === 'edit') st.input.value = selectedLabel(st.source.selectedOptions[0]);
  }

  function close(st=current) {
    if (!st || st !== current) return;
    current = null;
    cancelAnimationFrame(st.tracker);
    st.list.remove();
    st.list = null;
    st.input.setAttribute('aria-expanded','false');
    st.input.removeAttribute('aria-activedescendant');
    st.input.removeAttribute('aria-controls');
    st.items = [];
    st.nodes = [];
    st.prefix = '';
    sync(st);
  }

  function position(st) {
    const box = st.input.getBoundingClientRect(), list = st.list;
    if (!box.width || !box.height || box.bottom<=0 || box.top>=innerHeight || !st.input.isConnected || st.input.matches(':disabled')) {
      close(st);return;
    }
    st.anchor=box;
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
    const vw = viewport?.width || innerWidth, vh = viewport?.height || innerHeight;
    const below = top + vh - box.bottom - 12, above = box.top - top - 12;
    const min = Math.min(vw-16, Math.max(box.width,st.hasClients ? 355 : 154));
    list.style.minWidth = min+'px';
    list.style.maxWidth = Math.min(Math.max(box.width,480),vw-16)+'px';
    list.style.left = left+8+'px';
    const needed = Math.min(292,list.scrollHeight+2);
    const up = below < needed && above > below;
    list.style.maxHeight = Math.max(36,Math.min(292,up ? above : below))+'px';
    const x = Math.max(left+8, Math.min(box.left,left+vw-8-list.offsetWidth));
    const y = up ? box.top-4-list.offsetHeight : box.bottom+4;
    list.style.left = Math.round(x)+'px';
    list.style.top = Math.max(top+6, Math.min(y,top+vh-list.offsetHeight-6))+'px';
    list.dataset.side = up ? 'top' : 'bottom';
  }

  // The modal scales into place, and drawers may move without a resize event.
  // Track only an open menu and update its position only when the anchor moves.
  function track(st){
    if(current!==st)return;
    const box=st.input.getBoundingClientRect(),last=st.anchor;
    if(!last || last.x!==box.x || last.y!==box.y || last.width!==box.width || last.height!==box.height)position(st);
    if(current===st)st.tracker=requestAnimationFrame(()=>track(st));
  }

  function activate(st, index, reveal=true) {
    if (index<0 || !st.nodes[index] || itemDisabled(st.items[index])) return;
    st.nodes[st.index]?.classList.remove('active');
    st.index=index;
    const node=st.nodes[index];
    node.classList.add('active');
    st.input.setAttribute('aria-activedescendant',node.id);
    if(reveal){
      const y=node.offsetTop, end=y+node.offsetHeight, box=st.list;
      if(y < box.scrollTop+4) box.scrollTop=Math.max(0,y-4);
      else if(end>box.scrollTop+box.clientHeight-4) box.scrollTop=end-box.clientHeight+4;
    }
  }

  function choose(st,index) {
    const opt=st.items[index];
    if(st!==current || !opt || itemDisabled(opt) || !st.source.contains(opt) || st.input.matches(':disabled')) return;
    const source=st.source;
    if(st.kind==='free'){
      st.input.value=opt.value;
      close(st);
      st.committing=true;
      try{
        st.input.dispatchEvent(new Event('input',{bubbles:true}));
        st.input.dispatchEvent(new Event('change',{bubbles:true}));
      }finally{st.committing=false;}
      return;
    }
    // Select by index so customers with identical company names stay distinct.
    const changed=source.selectedIndex!==opt.index;
    source.selectedIndex=opt.index;
    close(st);
    if(st.kind==='fixed' && !changed) return;
    if(st.kind==='fixed') source.dispatchEvent(new Event('input',{bubbles:true}));
    source.dispatchEvent(new Event('change',{bubbles:true}));
    sync(st);
  }

  function render(st) {
    const list=st.list, q=st.query.trim().toLowerCase();
    const countryQuery=q && window.FTWCountry?.key(q);
    const options=Array.from(st.source.options);
    st.hasClients=options.some(o=>o.dataset.clientId);
    const byId=st.hasClients && window.FTWClientCode && typeof clients!=='undefined'
      ? new Map(clients.map(c=>[String(c.id),c])) : null;
    const fragment=document.createDocumentFragment();
    st.input.removeAttribute('aria-activedescendant');
    st.index=-1;st.items=[];st.nodes=[];
    let group=null,selected=-1,first=-1;
    const emptyLink=options.length===1 && options[0].value==='' && ['linkQuote','linkOrder'].includes(st.source.name);
    for(const o of options){
      if(emptyLink || o.hidden || o.closest('optgroup[hidden]'))continue;
      const client=byId?.get(o.dataset.clientId);
      const label=st.kind==='free' ? [o.value,o.label].filter(Boolean).join(' · ') : optionLabel(o,client,true);
      if(q && !label.toLowerCase().includes(q) && !(countryQuery && o.dataset.search?.includes(countryQuery))
        && !(client && window.FTWClientCode.matches(client,q)))continue;
      const parent=o.closest('optgroup');
      if (parent && parent!==group){
        const heading=document.createElement('div');
        heading.className='ftw-combo-group';heading.textContent=parent.label;fragment.append(heading);
      }
      group=parent;
      const i=st.items.length, node=document.createElement('div');
      const checked=st.kind==='free' ? st.input.value===o.value : o.selected;
      const disabled=itemDisabled(o);
      node.className='ftw-combo-item'+(checked?' sel':'');
      node.id=list.id+'-'+i;
      node.setAttribute('role','option');
      node.setAttribute('aria-selected',String(checked));
      if(disabled)node.setAttribute('aria-disabled','true');
      if(!disabled && first<0)first=i;
      if(!disabled && checked)selected=i;
      const text=document.createElement('span');text.textContent=label || '（空）';
      node.append(text);node.title=label;node.dataset.index=i;
      st.items.push(o);st.nodes.push(node);fragment.append(node);
    }
    if(!st.items.length){
      const empty=document.createElement('div');
      empty.className='ftw-combo-item empty';empty.setAttribute('role','status');
      empty.textContent=emptyLink ? (st.source.name==='linkQuote'?'该客户暂无可关联的报价':'该客户暂无可关联的订单') :
        st.kind==='free'?'未找到已有客户，可继续输入新公司名称':q?'无匹配选项':'暂无可选项';
      fragment.append(empty);
    }
    list.replaceChildren(fragment);
    list.scrollTop=0;
    position(st);
    if(current===st && st.kind!=='free')activate(st,selected>=0&&!q?selected:first);
  }

  function open(st,query='') {
    if(st.input.matches(':disabled') || !st.input.isConnected) return;
    if(current!==st){
      close();
      const list=document.createElement('div');
      list.className='ftw-combo-list';list.id='ftw-list-'+(++uid);
      list.setAttribute('role','listbox');
      list.setAttribute('aria-label',caption(st.input));
      list.addEventListener('mousedown',e=>{if(e.target!==list)e.preventDefault();e.stopPropagation()});
      list.addEventListener('pointerdown',e=>e.stopPropagation());
      list.addEventListener('click',e=>{
        e.preventDefault();e.stopPropagation();
        const node=e.target.closest('[data-index]');
        if(node)choose(st,Number(node.dataset.index));
      });
      document.body.append(list);
      st.input.setAttribute('aria-controls',list.id);
      st.input.setAttribute('aria-expanded','true');
      current=st;st.list=list;
      st.tracker=requestAnimationFrame(()=>track(st));
    }
    st.query=query;
    render(st);
  }
  function confirmCountry(st) {
    if(st.kind!=='edit' || !st.source.hasAttribute('data-country-select') || !st.query)return;
    const match=window.FTWCountry?.resolve(st.input.value);
    if(!match || match.label===st.source.value)return;
    const option=st.items.findIndex(o=>o.value===match.label && !itemDisabled(o));
    if(option>=0)choose(st,option);
  }

  function leave() {
    if(!current)return;
    confirmCountry(current);
    close();
  }

  function configure(source) {
    if(states.has(source))return;
    const free=source.matches('input[data-ftw-list]');
    if(!free && !isSingle(source))return;
    const kind=free?'free':source.hasAttribute('data-no-combo')?'fixed':'edit';
    const st={kind,source:free?document.getElementById(source.dataset.ftwList):source,input:source,index:-1,query:'',prefix:''};
    if(!st.source)return;
    if(kind==='edit'){
      const wrap=document.createElement('div');
      const input=document.createElement('input');
      wrap.className='ftw-combo';
      input.type='text';input.autocomplete='off';input.spellcheck=false;
      input.setAttribute('aria-label',caption(source));
      input.title='输入可筛选选项'+(source.title?' · '+source.title:'');
      input.disabled=source.disabled;
      input.placeholder='请选择';
      wrap.append(input);source.before(wrap);
      source.dataset.ftwCombo='1';source.style.display='none';
      st.input=input;st.wrap=wrap;
      source.addEventListener('change',()=>sync(st));
      sync(st);
    }
    const el=st.input;
    if(kind!=='fixed'){
      el.setAttribute('role','combobox');el.setAttribute('aria-autocomplete','list');
      el.addEventListener('focus',()=>{
        if(st.kind==='edit'){sync(st);el.select();}
        open(st);
      });
      el.addEventListener('click',()=>{
        if(st.kind==='edit' && (current!==st || !st.query))el.select();
        if(st!==current)open(st);
      });
      el.addEventListener('input',()=>{
        if(!st.committing && document.activeElement===el)open(st,el.value);
      });
    }
    if(!el.getAttribute('aria-label') && !el.hasAttribute('aria-labelledby'))el.setAttribute('aria-label',caption(source));
    el.setAttribute('aria-haspopup','listbox');el.setAttribute('aria-expanded','false');
    states.set(source,st);states.set(el,st);
  }

  function fixedControl(el) {
    if(!isSingle(el) || el.matches(':disabled') || el.hasAttribute('data-ftw-combo'))return null;
    if(!states.has(el))configure(el);
    const st=states.get(el);
    return st?.kind==='fixed'?st:null;
  }
  // Fixed-choice selects stay in their original layout, including filter bars and pagers.
  window.addEventListener('pointerdown',e=>{
    if(current && e.target!==current.input && !current.list.contains(e.target))leave();
    const st=fixedControl(e.target);
    if(st && e.button===0){e.preventDefault();st.input.focus({preventScroll:true});}
  },true);
  window.addEventListener('mousedown',e=>{
    if(e.button===0 && fixedControl(e.target))e.preventDefault();
  },true);
  window.addEventListener('click',e=>{
    const st=fixedControl(e.target);
    if(!st)return;
    e.preventDefault();e.stopPropagation();
    st.input.focus({preventScroll:true});
    if(st===current)close();else open(st);
  },true);

  function step(st,dir,count=1,edge=false){
    if(!st.items.length)return;
    let i=edge ? (dir>0?-1:st.items.length) : st.index;
    for(let n=0;n<st.items.length;n++){
      i=(i+dir+st.items.length)%st.items.length;
      if(itemDisabled(st.items[i]))continue;
      activate(st,i);
      if(--count<=0 || (dir>0?i===st.items.length-1:i===0))break;
    }
  }

  window.addEventListener('keydown',e=>{
    if(e.isComposing || e.keyCode===229)return;
    const st=states.get(e.target) || fixedControl(e.target);
    if(!st || st.input!==e.target || e.target.matches(':disabled'))return;
    const fixed=st.kind==='fixed', key=e.key;
    const take=()=>{e.preventDefault();e.stopImmediatePropagation()};
    if(key==='Tab'){if(current===st)leave();return;}
    if(key==='Escape'){
      if(current===st){take();close();}
      return;
    }
    if(key==='ArrowDown' || key==='ArrowUp'){
      take();
      if(e.altKey && key==='ArrowUp'){close(st);return;}
      if(st!==current)open(st);
      else step(st,key==='ArrowDown'?1:-1);
      return;
    }
    if(key==='Enter'||(fixed && key===' ')){
      if(st!==current){if(fixed){take();open(st);}return;}
      if(st.kind==='free' && st.index<0){take();close();return;}
      take();if(st.index>=0)choose(st,st.index);return;
    }
    if(fixed && key==='F4'){take();if(st===current)close();else open(st);return;}
    if((fixed || current===st) && (['PageDown','PageUp'].includes(key) || fixed && ['Home','End'].includes(key))){
      take();if(current!==st)open(st);
      step(st,['End','PageUp'].includes(key)?-1:1,key.startsWith('Page')?6:1,!key.startsWith('Page'));return;
    }
    if(fixed && key.length===1 && !e.metaKey && !e.ctrlKey && !e.altKey){
      take();if(st!==current)open(st);
      const time=Date.now();
      st.prefix=(time-st.typedAt<750?st.prefix:'')+key.toLowerCase();st.typedAt=time;
      const index=st.items.findIndex((o,i)=>!itemDisabled(o)&&st.nodes[i].textContent.toLowerCase().includes(st.prefix));
      if(index>=0)activate(st,index);
    }
  },true);

  window.addEventListener('focusin',e=>{
    if(current && current.input!==e.target && !current.list.contains(e.target))leave();
  },true);
  for(const type of ['ftw:modal-close','ftw:modal-replace']){
    document.addEventListener(type,()=>{if(current?.input.closest('#modal'))close()});
  }
  window.addEventListener('blur',leave);
  window.addEventListener('hashchange',()=>close());
  document.addEventListener('scroll',e=>{
    if(current && !current.list.contains(e.target))position(current);
  },true);
  const relocate=()=>{if(current)position(current)};
  window.addEventListener('resize',relocate);
  window.visualViewport?.addEventListener('resize',relocate);
  window.visualViewport?.addEventListener('scroll',relocate);
  document.addEventListener('reset',e=>{
    close();
    queueMicrotask(()=>e.target.querySelectorAll('select').forEach(s=>{const st=states.get(s);if(st)sync(st)}));
  },true);

  const fields='select,input[data-ftw-list]';
  function scan(root=document){
    if(root.matches?.(fields))configure(root);
    root.querySelectorAll(fields).forEach(configure);
  }
  function syncForm(root){
    root?.querySelectorAll('select[data-ftw-combo]').forEach(sel=>{
      const st=states.get(sel);
      if(st && st!==current)sync(st);
    });
  }
  // A customer selection can populate related fields without dispatching their own change.
  document.addEventListener('change',e=>{
    const form=e.target.form;
    if(form)queueMicrotask(()=>syncForm(form));
  },true);
  window.ftwComboSync=syncForm;
  // New dialogs and option lists can arrive in different DOM updates. Bind before paint.
  const observer=new MutationObserver(records=>{
    const changed=new Set(), forms=new Set();
    for(const rec of records){
      const el=rec.target;
      if(el.closest?.('.ftw-combo-list'))continue;
      if(rec.type==='attributes'){
        if(rec.attributeName==='disabled' || rec.attributeName==='selected')changed.add(el.closest('select'));
        continue;
      }
      const form=el.closest?.('form');
      if(form)forms.add(form);
      const owner=el.closest?.('select,datalist');
      if(owner){changed.add(owner);continue;}
      for(const n of rec.addedNodes)if(n.nodeType===1 && n.isConnected && !n.matches('.ftw-combo-list,.ftw-combo'))scan(n);
    }
    if(current && (!current.input.isConnected || !current.source.isConnected || current.input.matches(':disabled') ||
       current.input.closest('[hidden],[inert],.view:not(.active),#modal:not(.open),.drawer:not(.open),.fpanel:not(.open)')))close();
    forms.forEach(syncForm);
    for(const el of changed){
      if(!el)continue;
      const st=states.get(el);
      if(st?.kind==='edit'){
        st.input.disabled=el.disabled;
        if(st!==current || !st.query)sync(st);
      }
      if(current && el===current.source)render(current);
    }
  });
  observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','selected','hidden','inert']});
  window.ftwComboScan=()=>{scan();syncForm(document)};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',window.ftwComboScan);
  else scan();
})();

// Read the appearance before the first paint. This preference belongs to the current browser.
(() => {
  'use strict';
  const root = document.documentElement;
  const key = 'ftw.appearance.v1';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const accents = {
    blue:['钴蓝','#4265ed'], jade:['青碧','#008577'], iris:['鸢尾','#7754dc'],
    amber:['琥珀','#d17419'], rose:['玫红','#ca466d'], classic:['经典','#f7de32']
  };
  const modes = {light:'浅色', dark:'暗色', system:'跟随系统'};
  const icons = {
    light:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
    dark:'<path d="M20.8 14.4A9.2 9.2 0 019.6 3.2 9.2 9.2 0 1020.8 14.4Z"/>',
    system:'<rect x="2" y="4" width="20" height="14" rx="2"/><path d="M12 18v3m-4 0h8"/>',
    check:'<path d="m5 12 4 4 10-10"/>',
    close:'<path d="m6 6 12 12M6 18 18 6"/>',
    palette:'<path d="M12 3a9 9 0 0 0 0 18h1.5a2 2 0 0 0 1.6-3.2 2.4 2.4 0 0 1 1.9-3.9h1a3 3 0 0 0 3-3C21 6.3 16.4 3 12 3Z"/><path d="M7 12h.01M9 8.5h.01M13 7h.01M17 9h.01" stroke-width="2.75"/>'
  };
  const icon = id => '<svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[id]+'</svg>';
  function read(){
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  }
  let prefs;
  function apply(value) {
    const mode = Object.hasOwn(modes,value.mode) ? value.mode : 'light';
    const accent = Object.hasOwn(accents,value.accent) ? value.accent : 'blue';
    prefs={mode, accent};
    root.dataset.scheme = mode==='system' ? (system.matches ? 'dark':'light') : mode;
    root.dataset.accent = accent;
    root.dataset.mode = mode;
    document.querySelectorAll('[data-appearance-value]').forEach(button=>{
      button.setAttribute('aria-pressed',String(prefs[button.dataset.appearanceKey]===button.dataset.appearanceValue));
    });
    const quick=document.getElementById('appearanceQuick');
    if(quick){
      const next=root.dataset.scheme==='light'?'dark':'light';
      quick.title='切换到'+modes[next]+'模式';
      quick.setAttribute('aria-label',quick.title);
      quick.innerHTML=icon(next);
    }
    const opener=document.getElementById('appearanceOpen');
    if(opener) opener.title='界面外观 · '+modes[mode]+' · '+accents[accent][0];
    document.querySelectorAll('[data-appearance-summary]').forEach(el=>{
      el.textContent=modes[mode]+' · '+accents[accent][0];
    });
  }
  function set(patch) {
    apply({...prefs,...patch});
    try { localStorage.setItem(key,JSON.stringify(prefs)); } catch {}
  }
  function controls(host) {
    if(!host) return;
    const button=(type,value,content)=>'<button type="button" data-appearance-key="'+type+'" data-appearance-value="'+value+'">'+content+'</button>';
    const isSettings=host.id==='appearanceSettings';
    const sample='<span class="pref-mini" aria-hidden="true"><i></i><i></i><i></i></span>';
    const modeControls=Object.entries(modes).map(([id,label])=>button('mode',id,
      isSettings ? sample+'<span class="pref-mode-name">'+icon(id)+label+'<i>'+icon('check')+'</i></span>' : icon(id)+label
    )).join('');
    const colorControls=Object.entries(accents).map(([id,[label,color]])=>
      button('accent',id,'<span style="--swatch:'+color+'">'+icon('check')+'</span>'+label)
    ).join('');
    if(isSettings){
      host.querySelector('.pref-fields').innerHTML=`
        <div class="pref-row">
          <div class="pref-label" id="prefMode">显示模式</div>
          <div class="pref-modes" role="group" aria-labelledby="prefMode">${modeControls}</div>
        </div>
        <div class="pref-row">
          <div class="pref-label" id="prefAccent">强调色</div>
          <div class="pref-swatches" role="group" aria-labelledby="prefAccent">${colorControls}</div>
        </div>`;
    }else{
      host.innerHTML='<div class="appearance-modes" role="group" aria-label="明暗模式">'+modeControls+
        '</div><div class="appearance-caption">强调色</div><div class="appearance-colors" role="group" aria-label="强调色">'+colorControls+
        '</div><div class="appearance-foot"><span>仅在此浏览器保存</span><button type="button" data-appearance-reset>恢复默认</button></div>';
    }
    host.onclick=e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      if(btn.hasAttribute('data-appearance-reset'))set({mode:'light',accent:'blue'});
      else if(btn.dataset.appearanceKey)set({[btn.dataset.appearanceKey]:btn.dataset.appearanceValue});
    };
    apply(prefs);
  }
  function init() {
    const opener=document.getElementById('appearanceOpen');
    const panel=document.getElementById('appearancePanel');
    const quick=document.getElementById('appearanceQuick');
    if (!opener||!panel||!quick) return;
    opener.innerHTML=icon('palette');
    quick.onclick=()=>set({mode:root.dataset.scheme==='dark'?'light':'dark'});
    const close=panel.querySelector('[data-appearance-close]');
    close.innerHTML=icon('close');
    const hide=()=>{panel.hidden=true;opener.setAttribute('aria-expanded','false')};
    const locate=()=>{
      if(panel.hidden)return;
      const box=opener.getBoundingClientRect();
      panel.style.right=Math.max(10,Math.min(innerWidth-panel.offsetWidth-10,innerWidth-box.right-28))+'px';
      panel.style.top=(box.bottom+10)+'px';
    };
    opener.onclick=()=>{
      if(!panel.hidden){hide();return;}
      panel.hidden=false;
      opener.setAttribute('aria-expanded','true');
      locate();
      panel.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    };
    close.onclick=()=>{hide();opener.focus()};
    const outside=e=>{if(!panel.hidden&&!opener.contains(e.target)&&!panel.contains(e.target))hide()};
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',e=>{
      if(!panel.hidden&&e.key==='Escape'){e.preventDefault();e.stopPropagation();close.click()}
    },true);
    window.addEventListener('resize',locate);
    window.addEventListener('hashchange',hide);
    controls(panel.querySelector('.appearance-options'));
    const shortcut=document.querySelector('#flowSearchOpen kbd');
    if(shortcut&&!/Mac|iPhone|iPad/i.test(navigator.platform))shortcut.textContent='Ctrl K';
    document.querySelectorAll('.sidebar .nav-item[data-view]').forEach(item=>{
      const name=Array.from(item.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim();
      item.addEventListener('click',()=>{
        // Re-selecting the current view does not generate a hash change.
        if(item.classList.contains('active')){
          for(const animation of item.getAnimations({subtree:true})){
            if(animation.animationName==='ftw-nav-edge') animation.currentTime=0;
          }
        }
      });
      if(name){item.title=name;item.setAttribute('aria-label',name)}
    });
  }
  apply(read());
  system.addEventListener('change',()=>{if(prefs.mode==='system')apply(prefs)});
  window.addEventListener('storage',e=>{if(e.key===key||e.key===null)apply(read())});
  window.FTWAppearance=Object.freeze({set,controls});
  document.addEventListener('DOMContentLoaded',init,{once:true});
})();

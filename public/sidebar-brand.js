// Company-wide sidebar mark. Document logos and browser appearance stay independent.
(() => {
  'use strict';
  const endpoint = '/api/settings/sidebar-logo';
  const preset = 'category-images/catalog-overview.jpg?v=20261219brand1';
  const logo = document.getElementById('ftwBrandLogo');
  const actor = () => window.__ftwNoticeUser?.id;
  let current, inFlight, editor, generation = 0;

  function paint(box, value) {
    const sidebar = box === logo;
    const fallback = () => {
      if (sidebar) box.parentElement.classList.remove('with-brand-art');
      box.classList.remove('brand-art');
      box.textContent = 'FT';
    };
    if (value === 'ca') return fallback();
    if (sidebar && value==='catalog' && box.querySelector('img')?.getAttribute('src')===preset) return;
    if (sidebar) box.parentElement.classList.add('with-brand-art');
    const image = new Image();
    image.alt = '';
    image.decoding = 'async';
    image.onerror = () => { if (box.contains(image)) fallback(); };
    image.src = value === 'catalog' ? preset : value;
    box.classList.add('brand-art');
    box.replaceChildren(image);
  }
  function accept(next) {
    const valid = next?.value === 'catalog' || next?.value === 'ca' ||
      (typeof next?.value === 'string' && next.value.length <= 350000 &&
       /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(next.value));
    if (!valid || !Number.isSafeInteger(next.revision) || next.revision < 0) throw Error('无法读取工作台标志');
    if (current && current.revision > next.revision) return;
    if (current?.value !== next.value) paint(logo, next.value);
    current = next;
    editor?.update();
  }
  function refresh() {
    if (!actor() || inFlight) return inFlight;
    const session = generation;
    inFlight = api(endpoint).then(async response => {
      if (!response.ok) throw Error();
      const result = await response.json();
      if (session === generation) accept(result);
    }).catch(() => {
      if (session === generation) editor?.failed();
    }).finally(() => {
      if (session === generation) inFlight = null;
    });
    return inFlight;
  }

  // Normalize only custom uploads, retaining transparency and the original ratio.
  // The bundled company artwork is displayed directly from the supplied JPEG.
  async function prepare(file) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('请选择 PNG、JPG 或 WebP 图片。');
    if (!file.size || file.size > 5*1024*1024) throw Error('图片不能为空或超过 5 MB。');
    const url = URL.createObjectURL(file), image = new Image();
    try {
      image.src = url;
      try { await image.decode(); } catch { throw Error('图片无法打开，请换一张图片。'); }
      const w = image.naturalWidth, h = image.naturalHeight;
      if (!w || !h || w*h > 25000000) throw Error('图片尺寸过大或无效，请换一张较小的图片。');
      const scale = Math.min(1,384/w,144/h), canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w*scale));
      canvas.height = Math.max(1, Math.round(h*scale));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const value = canvas.toDataURL('image/png');
      if (!value.startsWith('data:image/png;base64,') || value.length>350000) throw Error('无法处理图片，请换一张较小的图片。');
      return value;
    } finally { URL.revokeObjectURL(url); }
  }

  function mount(root, canManage) {
    root.innerHTML = `
      <div class="pref-head">
        <h3 id="sidebarBrandHeading"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-5 5 6"/></svg>工作台标志</h3>
        <p>全公司共用，仅管理员和经理可修改。</p>
      </div>
      <div class="pref-row">
        <div class="pref-label">侧栏 Logo</div>
        <div class="brand-editor">
          <div class="brand-sample"><span class="brand-mark" role="img" aria-label="当前标志"></span></div>
          <div class="brand-control">
            ${canManage ? `<div class="brand-actions">
              <input type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="选择标志图片">
              <button type="button" class="btn" data-logo="upload" disabled><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/></svg>更换图片</button>
              <button type="button" class="brand-link" data-logo="catalog" hidden>恢复 产品图</button>
              <button type="button" class="brand-link" data-logo="ca" hidden>改用 FT</button>
            </div>
            <div class="pref-info">支持 PNG、JPG、WebP，最大 5 MB。仅更换侧栏标志，不影响单证。</div>` :
            '<div class="pref-info">标志显示在左上角，单证中的公司标志单独设置。</div>'}
            <div class="brand-feedback"><span role="status" aria-live="polite">正在读取标志…</span>
              <button type="button" class="brand-link" data-logo="retry" hidden>重新读取</button>
            </div>
          </div>
          ${canManage ? `<div class="brand-commit" hidden>
            <button type="button" class="btn" data-logo="cancel">取消</button>
            <button type="button" class="btn btn-pri" data-logo="save">保存标志</button>
          </div>` : ''}
        </div>
      </div>`;
    const find = selector => root.querySelector(selector);
    const button = key => find('[data-logo="'+key+'"]');
    const status = find('[role=status]'), sample = find('.brand-mark');
    const session = generation;
    const active = () => session === generation && root.isConnected;
    let pending = null, busy = false, shown = null, knownRevision = -1;
    const message = (text, error=false) => {
      status.textContent = text;
      status.classList.toggle('brand-problem', error);
    };
    function update() {
      if (!active() || !current) return;
      if (pending && knownRevision !== current.revision) {
        pending = null;
        message('其他人已更新标志，请查看最新标志后重新选择。',true);
      } else if (knownRevision < 0) message('');
      knownRevision = current.revision;
      button('retry').hidden = true;
      const value = pending || current.value;
      if (value !== shown) { paint(sample,value); shown = value; }
      sample.setAttribute('aria-label', (pending?'待保存':'当前')+'标志，'+(value==='catalog'?'产品图':value==='ca'?'FT':'自定义图片'));
      if (!canManage) return;
      button('catalog').hidden = value === 'catalog';
      button('ca').hidden = value === 'ca';
      find('.brand-commit').hidden = !pending;
      root.querySelectorAll('button').forEach(b=>{b.disabled=busy;});
    }
    editor = {update, failed(){
      if (!active()) return;
      message(current?'暂时无法更新，当前显示上次读取的标志。':'暂时无法读取工作台标志。',true);
      button('retry').hidden=false;
    }};
    button('retry').onclick = () => { button('retry').hidden=true; message('正在读取标志…'); refresh(); };
    update();
    refresh();
    if (!canManage) return;
    function choose(value) {
      if (!current || busy || !active()) return;
      pending = value === current.value ? null : value;
      message(pending ? '预览中，保存后全公司生效。' : '');
      update();
    }
    for (const key of ['catalog','ca']) button(key).onclick=()=>choose(key);
    button('cancel').onclick=()=>{ choose(current.value); button('upload').focus(); };
    const picker = find('input[type=file]');
    button('upload').onclick=()=>picker.click();
    picker.onchange=async()=>{
      const file=picker.files[0];
      picker.value='';
      if(!file || busy || !current) return;
      const version=current.revision;
      busy=true;update();message('正在处理图片…');
      try {
        const value=await prepare(file);
        if(!active())return;
        busy=false;
        if (version!==current.revision) { update(); message('标志已更新，请重新选择图片。',true); return; }
        choose(value);
        if(!pending)message('与当前标志相同。');
      } catch (error) {
        busy=false;update();message(error.message,true);
      }
    };
    button('save').onclick=async()=>{
      if (!pending || busy || !active()) return;
      busy=true;update();message('正在保存…');
      try {
        const response=await api(endpoint,{method:'PUT',body:JSON.stringify({value:pending,revision:knownRevision})});
        const result=await response.json().catch(()=>({}));
        if(session!==generation)return;
        if(response.status===409){ pending=null; await refresh(); throw Error('标志已由其他人修改，请核对后重新选择。'); }
        if(!response.ok)throw Error(result.error||'保存失败，请重试。');
        pending=null;
        accept(result);
        if(active()) { message('已保存，其他同事刷新或重新打开工作台后即可看到。'); busy=false; update(); button('upload').focus(); }
        try { localStorage.setItem('ftw.sidebarLogo.revision',String(result.revision)); } catch {}
      } catch(error) {
        if(active())message(error.message||'保存失败，请重试。',true);
      } finally {
        busy=false;update();
      }
    };
  }
  paint(logo,'catalog');
  document.addEventListener('ftw:session-change',()=>{
    generation++;
    current=null;editor=null;inFlight=null;
    if(actor()) refresh();
    else paint(logo,'catalog');
  });
  window.addEventListener('storage',e=>{if(e.key==='ftw.sidebarLogo.revision')refresh();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  window.FTWSidebarBrand={mount};
})();

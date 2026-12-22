// Design interactions reuse the authenticated CRM's records and existing editors.
(() => {
  const input = document.getElementById('globalSearch');
  const headerSearch = input.closest('.tb-search');
  const trigger = document.createElement('button');
  trigger.id = 'flowSearchOpen';
  trigger.type = 'button';
  trigger.className = 'tb-search flow-search-open';
  trigger.setAttribute('aria-label', '搜索档案编号、客户、询盘、订单和报价');
  trigger.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><span>搜档案编号、客户、单据…</span><kbd>⌘ K</kbd>';
  const palette = document.createElement('dialog');
  palette.className = 'flow-search-dialog';
  palette.setAttribute('aria-label', '全局搜索');
  palette.innerHTML = '<div class="flow-search-head"><button type="button" aria-label="关闭搜索">Esc</button></div><div class="flow-search-results" role="listbox" aria-label="搜索结果"></div><footer>↑ ↓ 选择 · Enter 打开 · Esc 关闭</footer>';
  palette.querySelector('.flow-search-head').prepend(input);
  headerSearch.replaceWith(trigger);
  document.body.append(palette);
  const results = palette.querySelector('.flow-search-results');
  input.setAttribute('aria-label', '搜索档案编号、客户、询盘、订单和报价');
  let choices = [], selected = 0;
  function closeSearch() { palette.close(); trigger.focus(); }
  function paintSearch() {
    const query = input.value.trim().toLocaleLowerCase();
    const lookup = window.FTWClientCode?.index(clients);
    const found = [
      {kind:'新建', label:'登记询盘', run:()=>window.openInqModal?.()},
      {kind:'新建', label:'新增客户', run:()=>openClientModal()},
      {kind:'新建', label:'新建报价', run:()=>openQuoteModal()},
      {kind:'新建', label:'新建任务', run:()=>window.openTaskModal?.()},
      ...clients.map(client=>({kind:'客户', client, label:[client.company||'未命名客户',client.clientCode].filter(Boolean).join(' · '), keywords:[client.contactName,client.country,client.contactEmail],run:()=>viewClientDetail(client.id)})),
      ...(window.getAllInquiries?.()||[]).map(inquiry=>({kind:'询盘',client:lookup?.(inquiry),label:[inquiry.clientName,inquiry.product].filter(Boolean).join(' · '),keywords:[inquiry.country,inquiry.contactName],run:()=>window.openInqModal?.(inquiry.id)})),
      ...orders.map(order=>({kind:'订单',client:lookup?.(order),label:[order.orderNo,order.clientName].filter(Boolean).join(' · '),run:()=>openOrderDetail(order.id)})),
      ...(window.getAllQuotations?.()||[]).map(quote=>({kind:'报价',client:lookup?.(quote),label:[quote.quoteNo,quote.clientName].filter(Boolean).join(' · '),run:()=>openQuoteModal(quote.id)}))
    ].filter(choice=>!query||[choice.label,...(choice.keywords||[])].join(' ').toLocaleLowerCase().includes(query)||window.FTWClientCode?.matches(choice.client,query));
    // A long inquiry history must not hide all orders and quotations for a code.
    if (found.some(x=>x.kind==='客户' && window.FTWClientCode?.exact(x.client,query))) {
      const first = [...new Set(found.map(x=>x.kind))].map(kind=>found.find(x=>x.kind===kind));
      choices = [...first, ...found.filter(x=>!first.includes(x))].slice(0,16);
    } else choices = found.slice(0,16);
    selected = Math.min(selected, Math.max(0,choices.length-1));
    results.innerHTML = choices.length ? choices.map((choice,index)=>`<button type="button" role="option" aria-selected="${index===selected}" data-search-index="${index}"><small>${esc(choice.kind)}</small><span>${esc(choice.label)}</span></button>`).join('') : '<div class="empty">没有找到匹配记录</div>';
    results.querySelectorAll('[data-search-index]').forEach(button=>button.onclick=()=>activate(Number(button.dataset.searchIndex)));
  }
  function activate(index) {
    const choice = choices[index];
    if (!choice) return;
    closeSearch();
    choice.run();
  }
  window.openFlowSearch = () => {
    if (!currentUser || document.querySelector('#modal.open')) return;
    input.value = ''; selected = 0; paintSearch();
    if (!palette.open) palette.showModal();
    input.focus();
  };
  trigger.onclick = window.openFlowSearch;
  palette.querySelector('button').onclick = closeSearch;
  palette.addEventListener('click',event=>{if(event.target===palette)closeSearch();});
  input.addEventListener('input',()=>{selected=0;paintSearch();});
  input.addEventListener('keydown',event=>{
    if (!['Enter','ArrowDown','ArrowUp'].includes(event.key)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if(event.key==='Enter')activate(selected);
    else {selected=Math.max(0,Math.min(choices.length-1,selected+(event.key==='ArrowDown'?1:-1)));paintSearch();results.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'});}
  },true);
  const aiToggle = document.getElementById('flowAIToggle');
  const aiContext = document.getElementById('flowAIContext');
  const signedIn = () => !!currentUser && window.__ftwNoticeUser?.id === currentUser.id;
  const pageAI = {
    quotations: {label:'AI 识别报价单', open:()=>openAiOrderRegister('quote')},
    orders: {label:'AI 识别订单', open:()=>openAiOrderRegister('order')},
    enquiry: {label:'AI 智能登记询盘', open:()=>openAiRegister()}
  };
  const activePage = () => document.querySelector('main > .view.active')?.id.slice('view-'.length);
  function updateAIEntries(view = activePage()) {
    const action = signedIn() && pageAI[view];
    aiToggle.hidden = !signedIn();
    aiContext.hidden = !action;
    if (!action) return;
    aiContext.title = action.label;
    aiContext.setAttribute('aria-label', action.label);
    aiContext.querySelector('span').textContent = action.label;
  }

  window.toggleFlowAssistant = open => {
    if (open !== false && !signedIn()) return;
    const assistant = open === false ? document.getElementById('flowAssistant') : ensureFlowAssistant();
    const wasOpen = !!assistant && !assistant.hidden;
    const next = typeof open === 'boolean' ? open : !wasOpen;
    const returnFocus = wasOpen && !next && assistant.contains(document.activeElement);
    if (assistant) assistant.hidden = !next;
    aiToggle.setAttribute('aria-expanded', String(next));
    aiToggle.setAttribute('aria-label', next ? '收起 AI 助手' : '打开 AI 助手');
    aiToggle.title = next ? '收起 AI 助手' : 'AI 助手';
    if (next) assistant.querySelector('#aiChatInput')?.focus();
    else if (returnFocus && signedIn()) aiToggle.focus();
  };
  aiToggle.onclick = () => window.toggleFlowAssistant();
  aiContext.onclick = () => {
    const action = signedIn() && pageAI[activePage()];
    if (!action) return;
    window.toggleFlowAssistant(false);
    action.open();
  };

  const previousActivation = window.onViewActivated;
  window.onViewActivated = view => {
    updateAIEntries(view);
    previousActivation?.(view);
  };
  document.addEventListener('ftw:session-change', () => {
    if (!signedIn()) window.toggleFlowAssistant(false);
    updateAIEntries();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !palette.open && !document.querySelector('#modal.open')) {
      window.toggleFlowAssistant(false);
    }
  });
  new MutationObserver(() => {
    if (!document.getElementById('loginOverlay').classList.contains('hidden')) {
      if (palette.open) palette.close();
      window.toggleFlowAssistant(false);
    }
  }).observe(document.getElementById('loginOverlay'), {attributes:true, attributeFilter:['class']});
  updateAIEntries();
  const tabs = document.createElement('div');
  tabs.className = 'flow-todo-filters'; tabs.setAttribute('aria-label','待办类型');
  tabs.innerHTML = '<button type="button" data-todo-scope="all" aria-pressed="true">全部 <span class="db-tab-count" id="dbTodoAll">0</span></button><button type="button" data-todo-scope="follow" aria-pressed="false">询盘跟进 <span class="db-tab-count" id="dbTodoFollow">0</span></button><button type="button" data-todo-scope="task" aria-pressed="false">任务 <span class="db-tab-count" id="dbTodoTask">0</span></button>';
  document.getElementById('dashboardTodoActions').prepend(tabs);
  tabs.querySelectorAll('button').forEach(button=>button.onclick=()=>{
    dashboardTodoScope=button.dataset.todoScope;
    tabs.querySelectorAll('button').forEach(tab=>tab.setAttribute('aria-pressed',String(tab===button)));
    renderTodoList();
  });
  tabs.addEventListener('keydown',event=>{
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const buttons=[...tabs.querySelectorAll('button')],index=buttons.indexOf(document.activeElement);
    const next=buttons[(index+(event.key==='ArrowRight'?1:2))%3];next.focus();next.click();
  });
  renderTodoList();
})();

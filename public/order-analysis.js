// The five choices are shared by the order and quotation forms, lists, and analysis.
(function (root) {
  const productionLine = '整线工程类';
  const categories = Object.freeze([productionLine, '通用输送设备类', '陶瓷辅机类', '窑炉', '通用配件']);
  const pending = '待归类';
  const normalizeOrderCategory = value => value === '整件工程类' ? productionLine : value;

  function quotationLookup(quotations) {
    const byId = new Map(quotations.map(quote => [String(quote.id), quote])), byOrder = new Map();
    for (const quote of quotations) {
      if (!quote.orderId) continue;
      const id = String(quote.orderId);
      byOrder.set(id, byOrder.has(id) ? null : quote);
    }
    return order => order.quoteId ? byId.get(String(order.quoteId)) : byOrder.get(String(order.id));
  }

  function readOrderCategory(order, quote) {
    const savedOrder = normalizeOrderCategory(order.orderCategory);
    const savedQuote = normalizeOrderCategory(quote?.orderCategory);
    if (categories.includes(savedOrder)) return { category: savedOrder, source: '订单管理' };
    if (categories.includes(savedQuote)) return { category: savedQuote, source: '来源报价' };
    return { category: pending, source: '未填写' };
  }

  function quoteFunnel({ quotes, orders, deals, customerOf, first, quoteDate, inPeriod }) {
    const numberKey = value => String(value || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
    const byNumber = new Map(), byId = new Map();
    for (const quote of quotes) {
      const number = numberKey(quote.quoteNo);
      if (!number) continue;
      const customer = customerOf(quote), date = quoteDate(quote);
      const parsed = Number(quote.version);
      const version = Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
      if (!byNumber.has(number)) byNumber.set(number, new Map());
      const families = byNumber.get(number);
      if (!families.has(customer)) families.set(customer, { number, customer, date, quote, version, converted:false });
      const family = families.get(customer);
      if (date && (!family.date || date < family.date)) family.date = date;
      if (version > family.version || (version === family.version && Number(quote.updatedAt || quote.createdAt) > Number(family.quote.updatedAt || family.quote.createdAt))) {
        family.quote = quote;
        family.version = version;
      }
      if (quote.id) byId.set(String(quote.id), family);
    }
    function match(order) {
      const source = order.quoteId && byId.get(String(order.quoteId));
      if (source) return source;
      const families = byNumber.get(numberKey(order.orderNo));
      if (!families) return null;
      const customer = customerOf(order);
      if (customer && families.has(customer)) return families.get(customer);
      if (families.size !== 1) return null;
      const only = families.values().next().value;
      return !customer || !only.customer ? only : null;
    }
    for (const order of orders) {
      const family = match(order);
      if (family) family.converted = true;
    }

    const byCustomer = new Map(), totals = new Map();
    function accumulate(groups, family, postFirst) {
      const row = groups.get(family.number) || { edits:0, converted:false, postFirst:false, postConverted:false };
      row.edits = Math.max(row.edits, family.version - 1);
      row.converted ||= family.converted;
      row.postFirst ||= postFirst;
      row.postConverted ||= postFirst && family.converted;
      groups.set(family.number,row);
    }
    for (const families of byNumber.values()) for (const family of families.values()) {
      if (!inPeriod(family.date)) continue;
      const firstDate = first.get(family.customer);
      const postFirst = !!firstDate && family.date > firstDate;
      accumulate(totals, family, postFirst);
      if (family.customer) {
        if (!byCustomer.has(family.customer)) byCustomer.set(family.customer,new Map());
        accumulate(byCustomer.get(family.customer),family,postFirst);
      }
    }

    const adjustments = [], dealEdits = new Map();
    let matched = 0;
    for (const { order, date } of deals) {
      if (!inPeriod(date)) continue;
      const family = match(order);
      if (!family) continue;
      matched++;
      const customer = customerOf(order), edits = family.version - 1;
      if (customer) {
        const row = dealEdits.get(customer) || { count:0, sum:0 };
        row.count++;
        row.sum += edits;
        dealEdits.set(customer,row);
      }
      if (edits > 1) adjustments.push({order,date,quote:family.quote,version:family.version,edits});
    }
    adjustments.sort((a,b) => b.edits - a.edits || b.date.localeCompare(a.date)
      || String(a.order.orderNo || a.order.id).localeCompare(String(b.order.orderNo || b.order.id)));

    function summarize(groups) {
      let converted = 0, edits = 0, postFirst = 0, postConverted = 0;
      for (const row of groups.values()) {
        converted += Number(row.converted);
        edits += row.edits;
        postFirst += Number(row.postFirst);
        postConverted += Number(row.postConverted);
      }
      return {count:groups.size,converted,averageEdits:groups.size ? edits / groups.size : null,postFirst,postConverted};
    }
    return {
      ...summarize(totals), matched, adjustments,
      customers:new Map([...byCustomer].map(([customer,rows])=>[customer,summarize(rows)])),
      dealEdits
    };
  }

  root.FTWOrderAnalysis = Object.freeze({ categories, pending, normalizeOrderCategory, quotationLookup, readOrderCategory, quoteFunnel });
})(globalThis);

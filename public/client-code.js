// The internal client ID is authoritative. Only legacy rows with no ID can use a unique company name.
(function (root) {
  'use strict';
  const key = v => String(v ?? '').normalize('NFKC').toUpperCase().replace(/[\s‐‑‒–—−-]+/g, '');
  const companyKey = v => String(v || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  const label = c => c?.clientCode || '';
  const codes = c => [label(c), ...(Array.isArray(c?.codeAliases) ? c.codeAliases : [])].filter(Boolean);
  const text = c => codes(c).join(' ');
  function matches(c, query) {
    const q = key(query);
    return !!q && !!c && codes(c).some(code => key(code).includes(q));
  }
  function exact(c, query) {
    const q = key(query);
    return !!q && !!c && codes(c).some(code => key(code) === q);
  }
  function index(clients) {
    const ids = new Map(), names = new Map();
    for (const c of clients || []) {
      if (!c) continue;
      if (c.id) ids.set(String(c.id), c);
      const name = companyKey(c.company);
      if (name) names.set(name, names.has(name) ? null : c);
    }
    return record => {
      if (!record) return null;
      const id = record.clientId || (['client','clients'].includes(record.refType) && record.refId) ||
        (['client','clients'].includes(record.relatedKind) && record.relatedId);
      return (id ? ids.get(String(id)) : names.get(companyKey(record.clientName))) || null;
    };
  }
  root.FTWClientCode = Object.freeze({key, label, text, matches, exact, index, find:(clients,record) => index(clients)(record)});
})(globalThis);

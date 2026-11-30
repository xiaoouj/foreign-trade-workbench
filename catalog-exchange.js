import { dateOrBlank } from './product-catalog.js';

const DAY = 86400000;
const LOOKBACK_DAYS = 7;
const todayInChina = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
const shiftDate = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);

export function catalogDisplayPrice(product, prices) {
  if (product.price != null && product.price !== '') {
    return {
      price: product.price, currency: product.currency, unit: product.unit,
      date: product.priceDate || '', kind: '参考价'
    };
  }
  const group = prices[0];
  if (!group) return null;
  return {
    price: group.latest?.price ?? group.min, max: group.latest ? undefined : group.max,
    currency: group.currency, unit: group.unit, date: group.latest?.date || '',
    kind: group.kind
  };
}

export function createCatalogExchange({ fetchRates = globalThis.fetch, today = todayInChina } = {}) {
  const cache = new Map();
  function yearRates(currency, year, cutoff) {
    const key = currency + ':' + year;
    const to = year === cutoff.slice(0, 4) ? cutoff : year + '-12-31';
    const cached = cache.get(key);
    if (cached?.to === to && cached.expires > Date.now()) return cached.promise;
    const from = shiftDate(year + '-01-01', -LOOKBACK_DAYS);
    const params = new URLSearchParams({ base: currency, quotes: 'CNY', from, to });
    const entry = { to, expires: Infinity };
    entry.promise = (async () => {
      const response = await fetchRates('https://api.frankfurter.dev/v2/rates?' + params, {
        signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) {
        if (response.status === 404 || response.status === 422) return new Map();
        throw new Error('Historical exchange rate request failed');
      }
      const rates = await response.json();
      const byDate = new Map();
      for (const row of rates) {
        if (row.base === currency && row.quote === 'CNY' && dateOrBlank(row.date)
            && row.date >= from && row.date <= to && Number.isFinite(row.rate) && row.rate > 0) {
          byDate.set(row.date, row.rate);
        }
      }
      return byDate;
    })().then(rates => {
      entry.expires = Date.now() + 12 * 60 * 60 * 1000;
      return { rates };
    }, () => {
      entry.expires = Date.now() + 30 * 1000;
      return { unavailable: true };
    });
    cache.delete(key);
    if (cache.size >= 96) cache.delete(cache.keys().next().value);
    cache.set(key, entry);
    return entry.promise;
  }

  return async prices => {
    const cutoff = today();
    return Promise.all(prices.map(async row => {
      if (!row) return null;
      const currency = String(row.currency || '').trim().toUpperCase();
      const shown = { ...row, currency };
      if (currency === 'CNY' || currency === 'RMB') {
        return { ...shown, currency: 'CNY', cny: row.price, cnyMax: row.max };
      }
      if (!/^[A-Z]{3}$/.test(currency)) return { ...shown, fxStatus: 'currency' };
      const date = dateOrBlank(row.date);
      if (!date || date > cutoff) return { ...shown, fxStatus: 'date' };
      const { rates, unavailable } = await yearRates(currency, date.slice(0, 4), cutoff);
      if (unavailable) return { ...shown, fxStatus: 'unavailable' };
      for (let offset = 0; offset <= LOOKBACK_DAYS; offset++) {
        const rateDate = shiftDate(date, -offset);
        const rate = rates.get(rateDate);
        if (rate) return { ...shown, cny: row.price * rate, rate, rateDate };
      }
      return { ...shown, fxStatus: 'missing' };
    }));
  };
}

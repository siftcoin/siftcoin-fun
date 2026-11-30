// api/trending.js - TRENDING JUJUR, multi-source, NO FAKE
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=30');
  if (req.method === 'OPTIONS') return res.status(200).end();
  const seen = new Map(); const errors = [];
  const add = (ca, sym, name, source, extra={}) => {
    if (!ca || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(ca)) return;
    if (seen.has(ca)) return;
    seen.set(ca, { ca, sym: String(sym||'').toUpperCase().slice(0,12), name: name||'', source, ...extra });
  };
  try {
    const r = await fetch('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1', { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('gecko '+r.status);
    const j = await r.json();
    for (const p of (j.data||[]).slice(0,10)) {
      const a = p.attributes; const base = p.relationships?.base_token?.data?.id?.split('_')[1];
      if (base) add(base, a?.name?.split(' / ')[0]||'', a?.name||'', 'GeckoTerminal', { pool: a?.address });
    }
  } catch(e){ errors.push('GeckoTerminal: '+e.message); }
  try {
    const r = await fetch('https://api.dexscreener.com/token-profiles/latest/v1');
    if (!r.ok) throw new Error('dex '+r.status);
    const j = await r.json();
    for (const c of (Array.isArray(j)?j:[]).filter(x=>x.chainId==='solana').slice(0,10)) add(c.tokenAddress, c.symbol, c.name, 'DexScreener');
  } catch(e){ errors.push('DexScreener: '+e.message); }
  try {
    const r = await fetch('https://frontend-api-v2.pump.fun/coins?offset=0&limit=10&sort=created_timestamp&order=DESC&includeNsfw=false', { headers: { accept: '*/*' } });
    if (r.ok) { const j = await r.json(); for (const c of (Array.isArray(j)?j:[]).slice(0,10)) add(c.mint, c.symbol, c.name, 'Pump.fun', { isPump: true }); }
    else throw new Error('pump '+r.status);
  } catch(e){ errors.push('Pump.fun: '+e.message); }
  const list = [...seen.values()].slice(0,12);
  if (!list.length) return res.status(502).json({ ok:false, list:[], errors, message: 'All trending sources down' });
  try {
    const cas = list.map(x=>x.ca).join(','); const r = await fetch('https://api.dexscreener.com/latest/dex/tokens/'+cas); const j = await r.json(); const map = {};
    for (const p of (j.pairs||[])) if (!map[p.baseToken.address]) map[p.baseToken.address]=p;
    for (const c of list) { const p = map[c.ca]; if (p) { c.priceUsd = p.priceUsd; c.change24h = p.priceChange?.h24; c.marketCap = p.marketCap; c.volume24h = p.volume?.h24; } }
  } catch(e){}
  return res.status(200).json({ ok:true, list, sources: [...new Set(list.map(x=>x.source))], errors });
}

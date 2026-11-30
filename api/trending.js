// api/trending.js - SiftCoin Trending - v2 with name + price enrichment
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
  if (req.method === 'OPTIONS') return res.status(200).end();
  const out = new Map();
  const sources = [];
  const add = (ca, sym, name, priceUsd, change24h, source) => {
    if (!ca || ca.length < 32 || ca.length > 44) return;
    if (ca === 'So11111111111111111111111111111111111111112') return;
    if (!out.has(ca)) out.set(ca, { ca, sym: (sym || ca.slice(0,4)).toUpperCase().slice(0,12), name: name || sym || 'Unknown', priceUsd: priceUsd || 0, change24h: change24h ?? null, source });
  };
  try {
    const r = await fetch('https://api.dexscreener.com/token-boosts/top/v1', { headers: { 'User-Agent': 'SiftCoin/1.0' } });
    if (r.ok) {
      const j = await r.json();
      let n = 0;
      for (const t of Array.isArray(j) ? j : []) {
        if (t.chainId !== 'solana') continue;
        add(t.tokenAddress, null, null, null, null, 'DexScreener');
        if (++n >= 12) break;
      }
      if (n > 0) sources.push('DexScreener');
    }
  } catch(e) {}
  if (out.size < 8) {
    try {
      const r = await fetch('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token&page=1', { headers: { accept: 'application/json', 'User-Agent': 'SiftCoin/1.0' } });
      if (r.ok) {
        const j = await r.json();
        const pools = j?.data || [];
        const inc = j?.included || [];
        const tokMap = {};
        for (const t of inc) if (t.type === 'token') tokMap[t.id] = t.attributes;
        let n = 0;
        for (const p of pools) {
          const a = p.attributes || {};
          const rel = p.relationships?.base_token?.data?.id;
          const tok = tokMap[rel] || {};
          const ca = a.address || tok.address;
          add(ca, tok.symbol || a.name, tok.name || a.name, parseFloat(a.base_token_price_usd || 0), parseFloat(a.price_change_percentage?.h24 || 0), 'GeckoTerminal');
          if (++n >= 12) break;
        }
        if (n > 0 && !sources.includes('GeckoTerminal')) sources.push('GeckoTerminal');
      }
    } catch(e) {}
  }
  // Enrich: ambil nama + harga asli dari DexScreener, biar sym bukan CA lagi
  try {
    const cas = [...out.keys()].slice(0, 12);
    if (cas.length) {
      const r = await fetch('https://api.dexscreener.com/latest/dex/tokens/' + cas.join(','), { headers: { 'User-Agent': 'SiftCoin/1.0' } });
      if (r.ok) {
        const j = await r.json();
        const best = {};
        for (const pair of (j?.pairs || [])) {
          const ca = pair.baseToken?.address;
          if (!ca) continue;
          if (!best[ca] || (pair.volume?.h24 || 0) > (best[ca].volume?.h24 || 0)) best[ca] = pair;
        }
        for (const ca of cas) {
          const p = best[ca];
          if (!p) continue;
          const cur = out.get(ca);
          if (cur) {
            cur.sym = (p.baseToken?.symbol || cur.sym).toUpperCase().slice(0,12);
            cur.name = p.baseToken?.name || cur.name;
            cur.priceUsd = parseFloat(p.priceUsd || 0) || cur.priceUsd;
            cur.change24h = parseFloat(p.priceChange?.h24 || 0);
          }
        }
      }
    }
  } catch(e) {}
  const list = [...out.values()].slice(0, 12);
  if (!list.length) return res.status(200).json({ ok: false, message: 'All trending sources down', list: [], sources: [] });
  return res.status(200).json({ ok: true, list, sources });
}

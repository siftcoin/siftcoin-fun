// api/trending.js - SiftCoin Trending - Robust version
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

  // 1. DexScreener - boosted tokens Solana (paling stabil)
  try {
    const r = await fetch('https://api.dexscreener.com/token-boosts/top/v1', { headers: { 'User-Agent': 'SiftCoin/1.0' } });
    if (r.ok) {
      const j = await r.json();
      let n = 0;
      for (const t of Array.isArray(j) ? j : []) {
        if (t.chainId !== 'solana') continue;
        add(t.tokenAddress, t.symbol || t.tokenAddress, t.name || t.symbol, null, null, 'DexScreener');
        if (++n >= 12) break;
      }
      if (n > 0) sources.push('DexScreener');
    }
  } catch(e) {}

  // 2. GeckoTerminal - trending pools Solana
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

  // 3. DexScreener search - fallback terakhir, cari pair Solana volume gede
  if (out.size < 6) {
    try {
      const r = await fetch('https://api.dexscreener.com/latest/dex/search?q=solana', { headers: { 'User-Agent': 'SiftCoin/1.0' } });
      if (r.ok) {
        const j = await r.json();
        let n = 0;
        for (const pair of (j?.pairs || []).slice(0, 30)) {
          if (pair.chainId !== 'solana') continue;
          add(pair.baseToken?.address, pair.baseToken?.symbol, pair.baseToken?.name, parseFloat(pair.priceUsd || 0), parseFloat(pair.priceChange?.h24 || 0), 'DexScreener');
          if (++n >= 10) break;
        }
        if (n > 0 && !sources.includes('DexScreener')) sources.push('DexScreener');
      }
    } catch(e) {}
  }

  const list = [...out.values()].slice(0, 12);
  if (!list.length) return res.status(200).json({ ok: false, message: 'All trending sources down', list: [], sources: [] });

  return res.status(200).json({ ok: true, list, sources });
}

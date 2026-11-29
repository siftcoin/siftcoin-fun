export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ reply: "Method Not Allowed" });

  let body = req.body || {};
  if (typeof body === "string") { try { body = JSON.parse(body); } catch(e){ body = {}; } }

  const message = body.message || "";
  const coin = body.coin || "";
  const ca = body.ca || body.address || "";
  const lang = body.lang || "EN";
  const type = body.type || "chat";
  const API_KEY = process.env.OPENROUTER_API_KEY;
  if (!API_KEY) return res.status(500).json({ reply: "API Key belum dipasang di Vercel bro." });

  const MODELS = {
    deepseek: "deepseek/deepseek-chat",
    luna: "openai/gpt-4o-mini"
  };

  async function callAI(modelKey, messages) {
    let model = MODELS[modelKey] || MODELS.deepseek;
    let r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + API_KEY, "Content-Type": "application/json", "HTTP-Referer": "https://siftcoin.fun", "X-Title": "Sifty" },
      body: JSON.stringify({ model, messages })
    });
    let data = await r.json();
    if (data.error) throw new Error(data.error.message || "model error");
    return data.choices?.[0]?.message?.content || "";
  }

  function tryParseJSON(txt) {
    try { return JSON.parse(txt.replace(/```json/g,"").replace(/```/g,"").trim()); } catch(e){ return null; }
  }

  // ===== SCAN COLLAB: Deepseek + Luna =====
  if (type === "scan" && ca) {
    try {
      let dex = null;
      try {
        let r = await fetch("https://api.dexscreener.com/latest/dex/tokens/" + ca);
        let j = await r.json();
        if (j.pairs && j.pairs.length > 0) {
          j.pairs.sort((a,b)=> (b.liquidity?.usd||0) - (a.liquidity?.usd||0));
          let p = j.pairs[0];
          dex = { name: p.baseToken?.name, symbol: p.baseToken?.symbol, price: p.priceUsd, priceChange24h: p.priceChange?.h24, liquidity: p.liquidity?.usd, volume24h: p.volume?.h24, fdv: p.fdv, marketCap: p.marketCap, dex: p.dexId, pair: p.pairAddress };
        }
      } catch(e){}
      let rug = null;
      try {
        let r2 = await fetch("https://api.rugcheck.xyz/v1/tokens/" + ca + "/report");
        let j2 = await r2.json();
        if (j2) rug = { mintAuthority: j2.tokenMeta?.mintAuthority, freezeAuthority: j2.tokenMeta?.freezeAuthority, topHolders: j2.topHolders?.slice(0,5).map(h=>({pct:h.pct, owner:h.owner})), risks: j2.risks?.map(x=>x.name + " - " + x.description), score: j2.score, scoreNormalised: j2.score_normalised, totalHolders: j2.totalHolders };
      } catch(e){}
      if (!dex && !rug) return res.status(200).json({ reply: lang==="ID" ? "CA gak ketemu boz." : "CA not found boss.", dex: null, rug: null, score: 0 });

      const realData = JSON.stringify({ dex, rug }, null, 2);
      const isID = lang === "ID";

      let deepseekText = await callAI("deepseek", [
        { role: "system", content: isID ? "Kamu Deepseek, junior analyst SiftCoin. Balas HANYA JSON: {\"score\":0-100, \"verdict\":\"SAFE / CAUTION / RUG\", \"redFlags\":[\"...\"], \"quickNote\":\"1-2 kalimat\"}. JANGAN NGARANG." : "You are Deepseek, junior analyst SiftCoin. Reply ONLY JSON: {\"score\":0-100, \"verdict\":\"SAFE / CAUTION / RUG\", \"redFlags\":[\"...\"], \"quickNote\":\"1-2 sentences\"}. DO NOT HALLUCINATE." },
        { role: "user", content: "CA: " + ca + "\nREAL DATA:\n" + realData }
      ]);
      let deep = tryParseJSON(deepseekText) || { score: 50, verdict: "CAUTION", redFlags: [], quickNote: deepseekText.slice(0,300) };

      let lunaText = await callAI("luna", [
        { role: "system", content: isID ? "Kamu Luna, SENIOR ANALYST SiftCoin. Verifikasi hasil Deepseek dari DATA REAL. Koreksi kalau dia salah. Balas HANYA JSON: {\"score\":0-100, \"verdict\":\"SAFE / CAUTION / RUG\", \"reason\":\"analisa final 3-4 kalimat gaul Jakarta, sebut angka asli\", \"roast\":\"1 kalimat roasting pedas lucu\", \"devRisk\":\"LOW/MEDIUM/HIGH\", \"lpStatus\":\"LOCKED/BURNED/NOT LOCKED/UNKNOWN\", \"deepNote\":\"1 insight elite\", \"agreedWithDeepseek\": true/false, \"correction\":\"apa yang dikoreksi atau '-'\"}" : "You are Luna, SENIOR ANALYST SiftCoin. Verify Deepseek result from REAL DATA. Correct if wrong. Reply ONLY JSON: {\"score\":0-100, \"verdict\":\"SAFE / CAUTION / RUG\", \"reason\":\"final analysis 3-4 sentences\", \"roast\":\"1 savage funny roast\", \"devRisk\":\"LOW/MEDIUM/HIGH\", \"lpStatus\":\"LOCKED/BURNED/NOT LOCKED/UNKNOWN\", \"deepNote\":\"1 elite insight\", \"agreedWithDeepseek\": true/false, \"correction\":\"what you corrected or '-'\"}" },
        { role: "user", content: "CA: " + ca + "\nREAL DATA:\n" + realData + "\n\nHASIL DEEPSEEK:\n" + JSON.stringify(deep) }
      ]);
      let final = tryParseJSON(lunaText) || { score: deep.score, verdict: deep.verdict, reason: deep.quickNote, roast: "", devRisk: "UNKNOWN", lpStatus: "UNKNOWN", deepNote: "", agreedWithDeepseek: true, correction: "-" };

      return res.status(200).json({ ...final, dex, rug, reply: final.reason, deepseek: deep, luna: final, usedModel: "deepseek+luna-collab" });
    } catch(e) {
      return res.status(500).json({ reply: "Scan collab error: " + e.message });
    }
  }

  // ===== CHAT BIASA =====
  try {
    const isID = lang === "ID";
    let sys = isID ? "Kamu Sifty, AI crypto Indonesia lucu, nyindir, roasting tapi jujur. Gaya gaul Jakarta. Coin user: " : "You are Sifty, funny savage honest Solana memecoin AI. Coin user is viewing: ";
    let reply = await callAI("deepseek", [
      { role: "system", content: sys + coin },
      { role: "user", content: message }
    ]);
    return res.status(200).json({ reply });
  } catch (e) {
    return res.status(500).json({ reply: "Sifty lagi error: " + e.message });
  }
}

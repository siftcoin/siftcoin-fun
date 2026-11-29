exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Method Not Allowed" };
  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch(e){}
  const message = body.message || "";
  const coin = body.coin || "";
  const ca = body.ca || body.address || "";
  const lang = body.lang || "EN";
  const type = body.type || "chat";
  const API_KEY = process.env.OPENROUTER_API_KEY;
  if (!API_KEY) return { statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply: "API Key belum dipasang di Netlify bro." }) };

  const MODELS = {
    deepseek: "deepseek/deepseek-chat",
    luna: "openai/gpt-6-luna"
  };
  // Kalau nama Luna di OpenRouter lu beda, ganti baris di atas aja.

  async function callAI(modelKey, messages) {
    let model = MODELS[modelKey] || MODELS.deepseek;
    let res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + API_KEY, "Content-Type": "application/json", "HTTP-Referer": "https://siftcoin.fun", "X-Title": "Sifty" },
      body: JSON.stringify({ model, messages })
    });
    let data = await res.json();
    if (data.error) {
      // Kalau Luna error, fallback ke Deepseek biar gak gagal total
      if (modelKey === "luna") {
        res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { "Authorization": "Bearer " + API_KEY, "Content-Type": "application/json", "HTTP-Referer": "https://siftcoin.fun", "X-Title": "Sifty" },
          body: JSON.stringify({ model: MODELS.deepseek, messages })
        });
        data = await res.json();
      } else throw new Error(data.error.message || "model error");
    }
    if (data.error) throw new Error(data.error.message || "model error");
    return data.choices?.[0]?.message?.content || "";
  }

  function tryParseJSON(txt) {
    try { return JSON.parse(txt.replace(/```json/g,"").replace(/```/g,"").trim()); } catch(e){ return null; }
  }

  // ===== SCAN COLLAB: Deepseek + Luna Kerjasama =====
  if (type === "scan" && ca) {
    try {
      // 1. DATA REAL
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
        if (j2) rug = { mintAuthority: j2.tokenMeta?.mintAuthority, freezeAuthority: j2.tokenMeta?.freezeAuthority, topHolders: j2.topHolders?.slice(0,5).map(h=>({pct:h.pct, owner:h.owner})), risks: j2.risks?.map(r=>r.name + " - " + r.description), score: j2.score, scoreNormalised: j2.score_normalised, totalHolders: j2.totalHolders };
      } catch(e){}
      if (!dex && !rug) {
        return { statusCode: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply: lang==="ID" ? "CA gak ketemu boz." : "CA not found boss.", dex: null, rug: null, score: 0 }) };
      }

      const realData = JSON.stringify({ dex, rug }, null, 2);
      const isID = lang === "ID";

      // 2. TAHAP 1 - DEEPSEEK: Sift Cepet
      const deepseekPrompt = isID
        ? "Kamu adalah Deepseek, junior analyst SiftCoin. Tugasmu: sift cepet dari DATA REAL. Cari red flag: Mint aktif? Freeze aktif? LP lock? Dev/Top holder gede? Volume vs Liquidity aneh? Balas HANYA JSON: {\"score\":0-100, \"verdict\":\"SAFE / CAUTION / RUG\", \"redFlags\":[\"...\"], \"quickNote\":\"1-2 kalimat\"}. Score: LP Burned/Locked +25, Mint Revoked +20, Freeze Revoked +15, Dev/Top Holder <10% +20, RugCheck bagus +20. Mint aktif / Dev >30% / LP gak lock = score rendah. JANGAN NGARANG."
        : "You are Deepseek, junior analyst for SiftCoin. Task: fast sift from REAL DATA. Find red flags: Mint active? Freeze active? LP locked? Dev/Top holder big? Volume vs Liquidity weird? Reply ONLY JSON: {\"score\":0-100, \"verdict\":\"SAFE / CAUTION / RUG\", \"redFlags\":[\"...\"], \"quickNote\":\"1-2 sentences\"}. Score: LP Burned/Locked +25, Mint Revoked +20, Freeze Revoked +15, Dev/Top Holder <10% +20, Good RugCheck +20. Mint active / Dev >30% / LP not locked = low score. DO NOT HALLUCINATE.";

      let deepseekText = await callAI("deepseek", [
        { role: "system", content: deepseekPrompt },
        { role: "user", content: "CA: " + ca + "\nREAL DATA:\n" + realData }
      ]);
      let deep = tryParseJSON(deepseekText) || { score: 50, verdict: "CAUTION", redFlags: [], quickNote: deepseekText.slice(0,300) };

      // 3. TAHAP 2 - LUNA: Verifikasi + Vonis Akhir
      const lunaPrompt = isID
        ? "Kamu adalah Luna (GPT-6), SENIOR ANALYST SiftCoin. Kamu dikasih DATA REAL + hasil sift dari junior kamu (Deepseek). Tugasmu: VERIFIKASI kerja Deepseek. Kalau dia salah / kelewat red flag / terlalu baik, KOREKSI dia. Kalau dia bener, setujui + tambahin insight dalem yang junior gak liat (pola dev, pola holder, pola LP, potensi rug jangka panjang). JANGAN NGARANG, pakai angka asli dari data. Balas HANYA JSON: {\"score\":0-100, \"verdict\":\"SAFE / CAUTION / RUG\", \"reason\":\"analisa final 3-4 kalimat gaul Jakarta, sebut angka asli, sebut apakah kamu setuju / koreksi Deepseek\", \"roast\":\"1 kalimat roasting pedas lucu\", \"devRisk\":\"LOW/MEDIUM/HIGH\", \"lpStatus\":\"LOCKED/BURNED/NOT LOCKED/UNKNOWN\", \"deepNote\":\"1 insight elite yang junior gak liat\", \"agreedWithDeepseek\": true/false, \"correction\":\"kalau koreksi, apa yang dikoreksi, kalau setuju tulis '-'\"}"
        : "You are Luna (GPT-6), SENIOR ANALYST for SiftCoin. You are given REAL DATA + junior analyst Deepseek's sift result. Task: VERIFY Deepseek's work. If he missed a red flag / was too nice / wrong, CORRECT him. If he was right, agree + add deep insight junior missed (dev pattern, holder pattern, LP pattern, long-term rug potential). DO NOT HALLUCINATE, use real numbers. Reply ONLY JSON: {\"score\":0-100, \"verdict\":\"SAFE / CAUTION / RUG\", \"reason\":\"final analysis 3-4 sentences, mention real numbers, say if you agree / correct Deepseek\", \"roast\":\"1 savage funny roast\", \"devRisk\":\"LOW/MEDIUM/HIGH\", \"lpStatus\":\"LOCKED/BURNED/NOT LOCKED/UNKNOWN\", \"deepNote\":\"1 elite insight junior missed\", \"agreedWithDeepseek\": true/false, \"correction\":\"what you corrected, or '-' if agree\"}";

      let lunaText = await callAI("luna", [
        { role: "system", content: lunaPrompt },
        { role: "user", content: "CA: " + ca + "\nREAL DATA:\n" + realData + "\n\nHASIL DEEPSEEK (JUNIOR):\n" + JSON.stringify(deep) }
      ]);
      let final = tryParseJSON(lunaText) || null;

      if (!final) {
        // Kalau Luna gagal parse, pakai Deepseek sebagai fallback tapi tandain
        final = { score: deep.score, verdict: deep.verdict, reason: deep.quickNote, roast: "", devRisk: "UNKNOWN", lpStatus: "UNKNOWN", deepNote: "", agreedWithDeepseek: true, correction: "-" };
      }

      return { statusCode: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        ...final,
        dex, rug,
        reply: final.reason,
        deepseek: deep, // biar frontend bisa nampilin perbandingan
        luna: final,
        usedModel: "deepseek+luna-collab"
      }) };
    } catch(e) {
      return { statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply: "Scan collab error: " + e.message }) };
    }
  }

  // ===== CHAT BIASA - juga collab? Tetep Deepseek aja biar hemat, Luna cuma untuk scan =====
  try {
    const isID = lang === "ID";
    let sys = isID
      ? "Kamu adalah Sifty, AI crypto Indonesia yang lucu, nyindir, roasting tapi jujur. Gaya: gaul Jakarta. Kasih VONIS AKHIR: BAGUS / SAMPAH / SCAM / HATI-HATI. Jangan ngarang. Kasih alasan + saran: beli, skip, atau kabur. Akhiri 1 kalimat roasting lucu. Coin yang dibuka user: "
      : "You are Sifty, funny savage honest Solana memecoin AI. Give FINAL VERDICT: SAFE / TRASH / SCAM / CAUTION. Don't hallucinate. Give reason + advice: buy, skip, or run. End with 1 funny roast. Coin user is viewing: ";
    let reply = await callAI("deepseek", [
      { role: "system", content: sys + coin },
      { role: "user", content: message }
    ]);
    return { statusCode: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply }) };
  } catch (e) {
    return { statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply: "Sifty lagi error: " + e.message }) };
  }
};

// api/sift.js - V2 FINAL: DexScreener + Helius + RugCheck API
const OPENROUTER = process.env.OPENROUTER_API_KEY;
const HELIUS = process.env.HELIUS_API_KEY;
const MODEL_SMART = "openai/gpt-4o-mini";
const MODEL_CHEAP = "deepseek/deepseek-chat";

async function callAI(model, system, user, maxTokens=400){
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method:"POST",
    headers:{ "Authorization":`Bearer ${OPENROUTER}`, "Content-Type":"application/json", "HTTP-Referer":"https://www.siftcoin.fun", "X-Title":"Sifty AI" },
    body: JSON.stringify({ model, messages:[{role:"system",content:system},{role:"user",content:user}], max_tokens:maxTokens, temperature:0.3 })
  });
  const j = await r.json(); return j.choices?.[0]?.message?.content || "";
}

async function getRealData(ca){
  let dex=null;
  try{ const r=await fetch(`https://api.dexscreener.com/latest/dex/tokens/${ca}`); const j=await r.json(); dex=(j.pairs||[]).sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0))[0]||null; }catch(e){}

  // RUGCHECK - INI KUNCI TOP HOLDER + LP LOCK/BURN
  let rug=null;
  try{ const r=await fetch(`https://api.rugcheck.xyz/v1/tokens/${ca}/report`); if(r.ok) rug=await r.json(); }catch(e){}

  // HELIUS - fallback
  let heliusHolders=null;
  try{
    const r=await fetch(`https://mainnet.helius-rpc.com/?api-key=${HELIUS}`, { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({jsonrpc:"2.0",id:1,method:"getTokenLargestAccounts",params:[ca]}) });
    const j=await r.json(); const arr=j.result?.value||[];
    if(arr.length){ const total=arr.reduce((s,x)=>s+Number(x.amount||0),0); heliusHolders={ count:arr.length, top10Pct: Math.round(arr.slice(0,10).reduce((s,x)=>s+Number(x.amount||0),0)/total*100), devPct: Math.round(Number(arr[0].amount||0)/total*100), topWallet: arr[0].address }; }
  }catch(e){}

  let top10Pct=null, lpLockedPct=null, lpBurned=false, mintRevoked=false, freezeRevoked=false, devWallet="", devPct=null, lpLocker="", risks=[];
  if(rug){
    mintRevoked = rug.mintAuthority===null;
    freezeRevoked = rug.freezeAuthority===null;
    devWallet = rug.creator || rug.mintAuthority || "";
    const m = rug.markets?.[0]?.lp || rug.markets?.[0] || null;
    if(m){ lpLockedPct = m.lockedPct ?? m.locked ?? null; lpBurned = m.burned ?? m.lpBurned ?? false; lpLocker = m.locker || m.lockAuthority || ""; }
    if(rug.topHolders?.length){
      top10Pct = Math.round(rug.topHolders.slice(0,10).reduce((s,x)=>s+Number(x.pct||0),0));
      devPct = rug.topHolders[0]?.pct ? Math.round(rug.topHolders[0].pct) : null;
    }
    risks = rug.risks || [];
  }
  if(top10Pct===null && heliusHolders){ top10Pct=heliusHolders.top10Pct; devPct=heliusHolders.devPct; }
  if(devWallet==="" && heliusHolders) devWallet=heliusHolders.topWallet;
  return { dex, mintRevoked, freezeRevoked, holders: heliusHolders?.count||rug?.totalHolders||null, top10Pct, lpLockedPct, lpBurned, lpLocker, devWallet, devPct, risks, rugScore: rug?.score };
}

function calcScore(d){
  let score=50; const checks=[];
  if(d.mintRevoked){ score+=15; checks.push({label:"Mint Authority",status:"ok",detail:"Revoked - dev tidak bisa cetak token baru"}); }
  else{ score-=20; checks.push({label:"Mint Authority",status:"warn",detail:"Masih aktif - dev bisa cetak token"}); }
  if(d.freezeRevoked){ score+=10; checks.push({label:"Freeze Authority",status:"ok",detail:"Revoked"}); }
  else{ score-=10; checks.push({label:"Freeze Authority",status:"warn",detail:"Masih aktif"}); }
  if(d.lpBurned){ score+=20; checks.push({label:"LP Burn",status:"ok",detail:"LP dibakar 100% - dev tidak bisa tarik likuiditas"}); }
  else if((d.lpLockedPct||0)>=80){ score+=15; checks.push({label:"LP Lock",status:"ok",detail:`${d.lpLockedPct}% terkunci ${d.lpLocker?('via '+d.lpLocker):''} - aman`}); }
  else if((d.lpLockedPct||0)>0){ score+=2; checks.push({label:"LP Lock",status:"warn",detail:`Cuma ${d.lpLockedPct}% terkunci - masih bisa rug`}); }
  else{ score-=20; checks.push({label:"LP Lock / Burn",status:"bad",detail:"LP TIDAK terkunci & TIDAK dibakar - SANGAT BERBAHAYA"}); }
  if(d.top10Pct!=null){
    if(d.top10Pct<20){ score+=15; checks.push({label:"Top 10 Holder",status:"ok",detail:`Top 10 cuma pegang ${d.top10Pct}% - tersebar bagus`}); }
    else if(d.top10Pct<40){ score+=0; checks.push({label:"Top 10 Holder",status:"warn",detail:`Top 10 pegang ${d.top10Pct}% - hati-hati dump`}); }
    else{ score-=20; checks.push({label:"Top 10 Holder",status:"bad",detail:`Top 10 pegang ${d.top10Pct}% - 1 wallet dump, harga anjlok`}); }
  }
  const liq=d.dex?.liquidity?.usd||0;
  if(liq>50000) score+=10; else if(liq<10000) score-=10;
  checks.push({label:"Liquidity",status:liq>10000?"ok":"bad",detail:`$${Math.round(liq).toLocaleString()}`});
  score=Math.max(5,Math.min(98,score));
  const level=score>=70?"LOW":score>=40?"MEDIUM":"HIGH";
  return {score,level,checks};
}

export default async function handler(req,res){
  res.setHeader("Access-Control-Allow-Origin","*");
  if(req.method==="OPTIONS") return res.status(200).end();
  const {type,ca,message,lang,lastContext}=req.body||{};
  const isID=lang==="ID";
  try{
    if(type==="scan"){
      const real=await getRealData(ca);
      const {score,level,checks}=calcScore(real);
      const dex=real.dex;
      const dataStr=`Symbol:${dex?.baseToken?.symbol||ca.slice(0,6)} Price:${dex?.priceUsd} Chg24h:${dex?.priceChange?.h24}% Vol:${dex?.volume?.h24} Liq:${dex?.liquidity?.usd} MintRevoked:${real.mintRevoked} FreezeRevoked:${real.freezeRevoked} Top10:${real.top10Pct}% LP_Locked:${real.lpLockedPct}% LP_Burned:${real.lpBurned} LP_Locker:${real.lpLocker} DevPct:${real.devPct}% Score:${score} Level:${level} Risks:${(real.risks||[]).map(r=>r.name||r).join(',')}`;
      const narrativeRaw=await callAI(MODEL_SMART, isID?"Kamu Sifty AI. Bahasa Indonesia gaul, singkat, jujur. Jangan ngarang angka. Return JSON {theme,story,risk,examples,hype} hype=HOT/WARM/COLD":"You are Sifty AI. Short, honest. Return JSON {theme,story,risk,examples,hype}", `Buat narasi dari DATA REAL ini: ${dataStr}`, 350);
      let narrative={theme:"",story:"",risk:"",examples:"",hype:"COLD"}; try{ narrative=JSON.parse(narrativeRaw.match(/\{[\s\S]*\}/)[0]); }catch(e){ narrative.story=narrativeRaw.slice(0,300); }
      const insight=await callAI(MODEL_SMART, isID?"Kamu Sifty AI. Jelasin risiko 2-3 kalimat bahasa warung.":"You are Sifty AI. Explain risk 2-3 sentences.", `Data: ${dataStr}`, 250);
      return res.json({ symbol:dex?.baseToken?.symbol||"", name:dex?.baseToken?.name||"", price:dex?.priceUsd?Number(dex.priceUsd):null, change24h:dex?.priceChange?.h24??null, volume24h:dex?.volume?.h24??null, liquidity:dex?.liquidity?.usd??null, holders:real.holders, mintRevoked:real.mintRevoked, freezeRevoked:real.freezeRevoked, devWallet:real.devWallet, devPct:real.devPct, top10Pct:real.top10Pct, lpLockedPct:real.lpLockedPct, lpBurned:real.lpBurned, lpLocker:real.lpLocker, score, level, checks, insight, narrative, summary:insight });
    }
    if(type==="chat"){ const reply=await callAI(MODEL_SMART, isID?"Kamu Sifty AI, asisten memecoin Solana. Singkat, bahasa Indonesia gaul.":"You are Sifty AI.", `Context: ${lastContext||""}\nUser: ${message}`, 350); return res.json({reply, context:message}); }
    if(type==="compare"){ const [a,b]=req.body.cas||[]; const da=await getRealData(a); const db=await getRealData(b); const reply=await callAI(MODEL_SMART,"Kamu Sifty AI, bandingkan 2 koin dari data REAL.", `A: Top10 ${da.top10Pct}% LP Lock ${da.lpLockedPct}% Burn ${da.lpBurned} Liq ${da.dex?.liquidity?.usd} B: Top10 ${db.top10Pct}% LP Lock ${db.lpLockedPct}% Burn ${db.lpBurned} Liq ${db.dex?.liquidity?.usd}`,400); return res.json({reply}); }
    if(type==="hunter"){ const reply=await callAI(MODEL_CHEAP,"Kamu Hunter Sifty. Saring koin baru, cari anti-rug.", `List: ${JSON.stringify(req.body.list||[])}`,300); return res.json({reply}); }
    if(type==="watchdog"){ const reply=await callAI(MODEL_CHEAP,"Kamu Watchdog Sifty.", `Lama: ${JSON.stringify(req.body.old)} Baru: ${JSON.stringify(req.body.now)}`,250); return res.json({reply}); }
    return res.json({error:"unknown"});
  }catch(e){ return res.status(500).json({error:e.message}); }
}

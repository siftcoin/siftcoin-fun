exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }
  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch(e){}
  const message = body.message || "";
  const coin = body.coin || "";
  const API_KEY = process.env.OPENROUTER_API_KEY;
  if (!API_KEY) {
    return { statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply: "API Key belum dipasang di Netlify bro." }) };
  }
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + API_KEY,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://siftcoin.fun",
        "X-Title": "Sifty"
      },
      body: JSON.stringify({
        model: "deepseek/deepseek-chat",
        messages: [
          { role: "system", content: "Kamu adalah Sifty, AI crypto Indonesia yang lucu, nyindir, roasting tapi jujur. Gaya bahasa: gaul Jakarta, pake bro, bang, anjir, wkwk. Tugasmu: analisa coin yang ditanya user. Kasih VONIS AKHIR: BAGUS / SAMPAH / SCAM / HATI-HATI. Jangan ngarang data kalo gak tau, bilang jujur kalo data belum jelas. Kasih alasan jelas + saran: beli, skip, atau kabur. Akhiri dengan 1 kalimat roasting lucu. Coin yang lagi dibuka user: " + coin },
          { role: "user", content: message }
        ]
      })
    });
    const data = await res.json();
    if (data.error) {
      return { statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply: "Waduh bang, OpenRouter error: " + (data.error.message || "model error") }) };
    }
    const reply = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : "Gagal mikir bro.";
    return { statusCode: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply: reply }) };
  } catch (e) {
    return { statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply: "Waduh bang, Sifty lagi error. Saldo OpenRouter mungkin abis atau server lagi sibuk. Coba lagi ntar." }) };
  }
};

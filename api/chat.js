// VULTRAVIS Pro server brain — keys live in Vercel Environment Variables, never in the browser.
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function geminiCall(sysText, userText, imageData) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY missing");
  const parts = [{ text: sysText + "\n\nUser: " + userText }];
  if (imageData) parts.push({ inline_data: { mime_type: imageData.mime, data: imageData.data } });
  const body = { contents: [{ parts }] };
  const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
  let lastErr = null;
  for (const m of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + m + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body)
      });
      const j = await r.json();
      if (r.ok) {
        const cand = j.candidates && j.candidates[0];
        const out = cand && cand.content && cand.content.parts ? cand.content.parts.map(p => p.text || "").join("") : "";
        if (out) return { text: out, brain: "Gemini " + m };
      }
      lastErr = new Error((j.error && j.error.message) || ("HTTP " + r.status));
      const msg = lastErr.message;
      if (r.status === 401 || r.status === 403) throw lastErr;
      if (r.status === 429 || /quota|exceeded|rate limit/i.test(msg)) break;
      if (/high demand|overloaded|503|try again later/i.test(msg)) { await sleep(5000 * (attempt + 1)); continue; }
      if (/no longer available|not found|not supported/i.test(msg)) break;
      throw lastErr;
    }
  }
  throw lastErr;
}

async function oaiCall(url, key, model, sysText, userText, imageData) {
  const content = imageData
    ? [{ type: "text", text: userText }, { type: "image_url", image_url: { url: "data:" + imageData.mime + ";base64," + imageData.data } }]
    : userText;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
    body: JSON.stringify({ model, messages: [{ role: "system", content: sysText }, { role: "user", content }] })
  });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || ("HTTP " + r.status));
  const out = j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : "";
  if (!out) throw new Error("empty reply");
  return out;
}

async function groqCall(sysText, userText, imageData) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error("GROQ_API_KEY missing");
  const models = imageData ? ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"] : ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"];
  let lastErr = null;
  for (const m of models) {
    try {
      const out = await oaiCall("https://api.groq.com/openai/v1/chat/completions", key, m, sysText, userText, imageData);
      return { text: out, brain: "Groq " + m };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function openRouterCall(sysText, userText, imageData) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY missing");
  const out = await oaiCall("https://openrouter.ai/api/v1/chat/completions", key, "openrouter/free", sysText, userText, imageData);
  return { text: out, brain: "OpenRouter free" };
}

async function mistralCall(sysText, userText, imageData) {
  const key = process.env.MISTRAL_API_KEY;
  if (!key) throw new Error("MISTRAL_API_KEY missing");
  const models = ["mistral-small-latest", "ministral-8b-latest"];
  let lastErr = null;
  for (const m of models) {
    try {
      const out = await oaiCall("https://api.mistral.ai/v1/chat/completions", key, m, sysText, userText, imageData);
      return { text: out, brain: "Mistral " + m };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { sysText, userText, imageData } = req.body || {};
  if (!userText && !imageData) return res.status(400).json({ error: "userText missing" });
  const chain = [geminiCall, groqCall, openRouterCall, mistralCall];
  let lastErr = null;
  for (const fn of chain) {
    try {
      const out = await fn(sysText || "You are VULTRAVIS.", userText || "", imageData || null);
      return res.status(200).json(out);
    } catch (e) { lastErr = e; }
  }
  return res.status(502).json({ error: lastErr ? lastErr.message : "all brains failed" });
}

module.exports = handler;

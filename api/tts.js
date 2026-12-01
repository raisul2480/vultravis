// VULTRAVIS Altron V1 — ElevenLabs voice server (Vercel serverless function)
// GitHub e file ta rakho: api/tts.js
// Vercel Environment Variables lagbe:
//   ELEVENLABS_API_KEY
//   ELEVENLABS_VOICE_ID
// Key kokhono code, chat ba screenshot e bosabe na.

function cleanText(text) {
  return String(text || "")
    .replace(/[*#`_>]/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}

async function handler(req, res) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = process.env.ELEVENLABS_VOICE_ID;

  // Browser theke check: /api/tts?check=1  (key dekhay na, sudhu configured kina bole)
  if (req.method === "GET") {
    return res.status(200).json({
      voice_configured: Boolean(apiKey && voiceId),
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST only", code: "method" });
  }

  if (!apiKey || !voiceId) {
    return res.status(501).json({ error: "Voice not configured", code: "not_configured" });
  }

  const text = cleanText(req.body && req.body.text);
  if (!text) {
    return res.status(400).json({ error: "text required", code: "no_text" });
  }

  try {
    const response = await fetch(
      "https://api.elevenlabs.io/v1/text-to-speech/" + encodeURIComponent(voiceId),
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: text,
          // Flash model: fast, free credit ordhek khoroch hoy
          model_id: "eleven_flash_v2_5",
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75,
            style: 0.2,
            use_speaker_boost: true,
          },
        }),
      }
    );

    if (!response.ok) {
      let code = "voice_failed";
      if (response.status === 402) code = "voice_paid_required";
      if (response.status === 404) code = "voice_not_found";
      if (response.status === 401) code = "bad_key";
      if (response.status === 429) code = "quota";
      // Client ei code dekhe browser voice fallback use korbe
      return res.status(502).json({ error: "voice_failed", code: code, status: response.status });
    }

    const audioBuffer = Buffer.from(await response.arrayBuffer());
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(audioBuffer);
  } catch (e) {
    return res.status(502).json({ error: "voice_failed", code: "network" });
  }
}

module.exports = handler;

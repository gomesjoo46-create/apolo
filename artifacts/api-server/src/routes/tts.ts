import { Router } from "express";

const router = Router();

// ── POST /api/tts ─────────────────────────────────────────────────────────────
// Converts a text chunk to MP3 via Google Cloud Text-to-Speech Neural2.
// Returns { audioContent: base64 } ready to embed as "data:audio/mp3;base64,…"
// Caller splits long texts into ≤4500 char chunks before calling (useTTS hook).
router.post("/tts", async (req, res): Promise<void> => {
  const { text, voice = "pt-BR-Neural2-C" } = req.body as {
    text?: string;
    voice?: string;
  };

  if (!text || typeof text !== "string" || text.trim() === "") {
    res.status(400).json({ error: "text is required" });
    return;
  }

  const apiKey = process.env.GOOGLE_TTS_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: "GOOGLE_TTS_API_KEY is not configured" });
    return;
  }

  try {
    const gcpRes = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: { text: text.slice(0, 5000) },
          voice: { languageCode: "pt-BR", name: voice },
          audioConfig: {
            audioEncoding: "MP3",
            speakingRate: 0.92,
            pitch: 0.0,
          },
        }),
      },
    );

    if (!gcpRes.ok) {
      const errBody = await gcpRes.text();
      console.error("[tts] GCP error:", gcpRes.status, errBody.slice(0, 300));
      // Mensagens amigáveis para erros de autenticação/configuração
      if (gcpRes.status === 401 || gcpRes.status === 403) {
        res.status(503).json({ error: "Voz não disponível no momento." });
        return;
      }
      res.status(gcpRes.status).json({ error: `Erro ao gerar voz (${gcpRes.status}).` });
      return;
    }

    const data = (await gcpRes.json()) as { audioContent: string };
    res.json({ audioContent: data.audioContent });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    console.error("[tts] fetch error:", msg);
    res.status(500).json({ error: `TTS request failed: ${msg}` });
  }
});

export default router;

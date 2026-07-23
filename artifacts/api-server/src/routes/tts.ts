import { Router } from "express";

const router = Router();

// ── Divide texto em chunks de ≤150 chars no limite de palavras ────────────────
function splitTextChunks(text: string, maxLen = 150): string[] {
  const chunks: string[] = [];
  let remaining = text.trim();
  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      chunks.push(remaining);
      break;
    }
    // Corta no último espaço antes de maxLen
    let cut = remaining.lastIndexOf(" ", maxLen);
    if (cut <= 0) cut = maxLen;
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  return chunks.filter(Boolean);
}

// ── POST /api/tts ─────────────────────────────────────────────────────────────
// Converte texto em MP3 via Google Translate TTS (pt-BR, sem API key).
// Divide o texto em chunks, busca cada um em paralelo, concatena e retorna
// { audioContent: base64 } — mesmo contrato que o frontend já usa.
router.post("/tts", async (req, res): Promise<void> => {
  const { text } = req.body as { text?: string };

  if (!text || typeof text !== "string" || text.trim() === "") {
    res.status(400).json({ error: "text is required" });
    return;
  }

  try {
    const chunks = splitTextChunks(text.slice(0, 5000));

    // Busca todos os chunks em paralelo
    const buffers = await Promise.all(
      chunks.map(async (chunk) => {
        const url =
          `https://translate.google.com/translate_tts` +
          `?ie=UTF-8&client=tw-ob&tl=pt-BR&q=${encodeURIComponent(chunk)}`;

        const resp = await fetch(url, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            Referer: "https://translate.google.com/",
          },
        });

        if (!resp.ok) {
          console.warn(`[tts] chunk failed (${resp.status}): "${chunk.slice(0, 40)}..."`);
          return Buffer.alloc(0);
        }

        return Buffer.from(await resp.arrayBuffer());
      }),
    );

    const combined = Buffer.concat(buffers.filter((b) => b.length > 0));

    if (combined.length === 0) {
      res.status(502).json({ error: "Não foi possível gerar o áudio." });
      return;
    }

    res.json({ audioContent: combined.toString("base64") });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    console.error("[tts] error:", msg);
    res.status(500).json({ error: "Erro ao gerar áudio." });
  }
});

export default router;

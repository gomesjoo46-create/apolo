import { Router } from "express";
import { ai } from "@workspace/integrations-gemini-ai";

const router = Router();

// POST /api/cards/analyze-image
// Accepts a base64-encoded image and uses Gemini Vision to extract eFootball card data.
router.post("/cards/analyze-image", async (req, res): Promise<void> => {
  const { imageBase64, mimeType } = req.body as {
    imageBase64?: string;
    mimeType?: string;
  };

  if (!imageBase64 || typeof imageBase64 !== "string") {
    res.status(400).json({ error: "imageBase64 is required" });
    return;
  }

  const imgMime = (mimeType as string) || "image/jpeg";

  const prompt = `You are analyzing a screenshot of an eFootball 2026 player card.
Extract ALL visible data from the card and return a JSON object with exactly these fields:

{
  "playerName": "full player name as shown on the card (string or null)",
  "variant": "card type — one of: Base, Destaque, Big Time, Show Time, Épico, Lenda, Contrato Selecionado (string or null)",
  "overall": number (the OVR/overall rating, integer 1-99 or null),
  "pace": number or null,
  "shooting": number or null,
  "passing": number or null,
  "dribbling": number or null,
  "defending": number or null,
  "physical": number or null,
  "skills": ["array of skill/ability names visible on the card"] (empty array if none visible),
  "growthType": "one of: Explosivo, Equilibrado, Fixo (or null if not visible)",
  "confidence": "high | medium | low"
}

Rules:
- Return ONLY the JSON object, no markdown fences, no explanation.
- If a value is not visible or unreadable, use null.
- For "variant", map common eFootball card names: standard/base = "Base", featured = "Destaque", big time = "Big Time", show time = "Show Time", epic = "Épico", legend = "Lenda", selected contract = "Contrato Selecionado".
- Attributes PAC=pace, SHO=shooting, PAS=passing, DRI=dribbling, DEF=defending, PHY=physical.
- All stat values must be integers between 1 and 99.`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: imgMime,
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
      ],
      config: { maxOutputTokens: 8192 },
    });

    const raw = response.text ?? "";

    // Strip markdown fences if present
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      res.status(422).json({
        error: "Could not parse AI response as JSON",
        raw: raw.slice(0, 500),
      });
      return;
    }

    // Sanitize numbers — ensure stats are integers within range
    const statFields = ["overall", "pace", "shooting", "passing", "dribbling", "defending", "physical"];
    for (const field of statFields) {
      const v = parsed[field];
      if (v !== null && v !== undefined) {
        const n = Math.round(Number(v));
        parsed[field] = Number.isFinite(n) && n >= 1 && n <= 99 ? n : null;
      } else {
        parsed[field] = null;
      }
    }

    if (!Array.isArray(parsed.skills)) parsed.skills = [];

    res.json({ success: true, data: parsed });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: `Gemini analysis failed: ${msg}` });
  }
});

export default router;

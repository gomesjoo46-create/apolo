import { Router } from "express";
import { ai } from "@workspace/integrations-gemini-ai";

const router = Router();

// POST /api/cards/analyze-image
// Uses Gemini Vision to extract ALL data from an eFootball 2026 player card screenshot.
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

  const prompt = `You are analyzing a screenshot of an eFootball 2026 player card (the game uses Brazilian Portuguese labels).
Extract EVERY visible piece of data and return it as a single JSON object with exactly the structure below.
Use null for any field that is not visible or is unreadable — NEVER invent values.

{
  "playerName": "full player name as shown (string or null)",
  "position": "position code exactly as shown, e.g. CF, SS, AMF, CMF, DMF, LMF, RMF, LWF, RWF, LB, RB, CB, GK (string or null)",
  "nationality": "country name or null",
  "club": "club or national team name or null",
  "variant": "one of: Base, Destaque, Big Time, Show Time, Épico, Lenda, Contrato Selecionado (null if unrecognised)",
  "overall": integer 1-99 or null,

  "pace":      integer 1-99 or null,
  "shooting":  integer 1-99 or null,
  "passing":   integer 1-99 or null,
  "dribbling": integer 1-99 or null,
  "defending": integer 1-99 or null,
  "physical":  integer 1-99 or null,

  "attacking": {
    "offensiveTalent":  integer or null,
    "ballControl":      integer or null,
    "dribble":          integer or null,
    "tightPossession":  integer or null,
    "lowPass":          integer or null,
    "loftedPass":       integer or null,
    "finishing":        integer or null,
    "heading":          integer or null,
    "setPlayTaking":    integer or null,
    "curl":             integer or null
  },

  "athletic": {
    "speed":           integer or null,
    "acceleration":    integer or null,
    "kickingPower":    integer or null,
    "jump":            integer or null,
    "physicalContact": integer or null,
    "balance":         integer or null,
    "stamina":         integer or null
  },

  "defensive": {
    "defensiveTalent":      integer or null,
    "defensiveEngagement":  integer or null,
    "tackle":               integer or null,
    "aggression":           integer or null,
    "goalkeepingTalent":    integer or null,
    "goalkeepingFirmness":  integer or null
  },

  "pdi": {
    "pas": integer or null,
    "dri": integer or null,
    "des": integer or null,
    "per": integer or null,
    "aer": integer or null,
    "def": integer or null
  },

  "skills":     ["array of skill/ability names exactly as shown — empty array if none visible"],
  "growthType": "Explosivo | Equilibrado | Fixo (or null if not visible)",
  "confidence": "high | medium | low"
}

Label mappings for Brazilian Portuguese cards:
- Talento ofensivo → offensiveTalent
- Controle de bola → ballControl
- Drible → dribble
- Condução firme → tightPossession
- Passe rasteiro → lowPass
- Passe alto → loftedPass
- Finalização → finishing
- Cabeçada → heading
- Cobrança de bola parada → setPlayTaking
- Curva → curl
- Velocidade → speed
- Aceleração → acceleration
- Força do chute → kickingPower
- Salto → jump
- Contato físico → physicalContact
- Equilíbrio → balance
- Resistência → stamina
- Talento defensivo → defensiveTalent
- Dedicação defensiva → defensiveEngagement
- Desarme → tackle
- Agressividade → aggression
- Talento de GO → goalkeepingTalent
- Firmeza do GO → goalkeepingFirmness
- PDI row labels: PAS, DRI, DES, PER, AER, DEF

Rules:
- Return ONLY the JSON object. No markdown fences, no explanation, no extra text.
- Every integer stat must be between 1 and 99 inclusive. If a number is outside this range, return null.
- The "attacking", "athletic", "defensive", and "pdi" objects must always be present (with null values if not visible).
- For "variant" mapping: standard/base = "Base", featured/destaque = "Destaque", big time = "Big Time", show time = "Show Time", epic/épico = "Épico", legend/lenda = "Lenda", selected contract = "Contrato Selecionado".
- Aggregate bars (pace/shooting/passing/dribbling/defending/physical) are the 6 summary bars — extract them separately from the individual stats.
- Set confidence to "high" if most fields are readable, "medium" if partial, "low" if only identification is available.`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: imgMime, data: imageBase64 } },
            { text: prompt },
          ],
        },
      ],
      config: { maxOutputTokens: 8192 },
    });

    const raw = response.text ?? "";

    // Extract JSON — handle markdown fences or stray text
    const firstBrace = raw.indexOf("{");
    const lastBrace  = raw.lastIndexOf("}");
    if (firstBrace === -1 || lastBrace === -1) {
      res.status(422).json({ error: "AI did not return a JSON object", raw: raw.slice(0, 400) });
      return;
    }
    const cleaned = raw.slice(firstBrace, lastBrace + 1);

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      res.status(422).json({ error: "Could not parse AI response as JSON", raw: raw.slice(0, 500) });
      return;
    }

    // Sanitize top-level stat integers
    const topStatFields = ["overall", "pace", "shooting", "passing", "dribbling", "defending", "physical"];
    for (const field of topStatFields) {
      const v = parsed[field];
      if (v !== null && v !== undefined) {
        const n = Math.round(Number(v));
        parsed[field] = Number.isFinite(n) && n >= 1 && n <= 99 ? n : null;
      } else {
        parsed[field] = null;
      }
    }

    // Sanitize nested stat groups
    const nestedGroups = ["attacking", "athletic", "defensive", "pdi"] as const;
    for (const group of nestedGroups) {
      const obj = (parsed[group] ?? {}) as Record<string, unknown>;
      const sanitized: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (v !== null && v !== undefined) {
          const n = Math.round(Number(v));
          sanitized[k] = Number.isFinite(n) && n >= 1 && n <= 99 ? n : null;
        } else {
          sanitized[k] = null;
        }
      }
      parsed[group] = sanitized;
    }

    // Ensure skills is always an array
    if (!Array.isArray(parsed.skills)) parsed.skills = [];

    // Ensure nested groups exist even if Gemini omitted them
    for (const group of nestedGroups) {
      if (typeof parsed[group] !== "object" || parsed[group] === null) {
        parsed[group] = {};
      }
    }

    res.json({ success: true, data: parsed });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: `Gemini analysis failed: ${msg}` });
  }
});

export default router;

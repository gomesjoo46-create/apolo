import { Router } from "express";
import { eq, and } from "drizzle-orm";
import { db, playersTable, playerCardsTable } from "@workspace/db";
import { AnalyzeTeamBody } from "@workspace/api-zod";
import { ai } from "@workspace/integrations-gemini-ai";
import { buildKnowledgeContext } from "../knowledge/efootball-knowledge";

const router = Router();

// ── Position groupings — covers both DB codes (CF/CM/CB/GK) and future imports ─
const ATTACKER_POSITIONS   = ["CF", "SS", "LWF", "RWF"];
const MIDFIELDER_POSITIONS = ["CM", "CMF", "AMF", "DMF", "LMF", "RMF", "CAM", "CDM", "LM", "RM"];
const DEFENDER_POSITIONS   = ["CB", "LB", "RB", "LWB", "RWB"];
const KEEPER_POSITIONS     = ["GK"];

type PlayerRow = {
  id: number; name: string; club: string; position: string;
  nationality: string | null; age: number | null; jerseyNumber: number | null;
  overall: number | null; pace: number | null; shooting: number | null;
  passing: number | null; dribbling: number | null; defending: number | null;
  physical: number | null;
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function avg(arr: (number | null)[], fallback = 70): number {
  const valid = arr.filter((n): n is number => n != null);
  return valid.length > 0 ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : fallback;
}

function statLabel(v: number | null): string {
  return v != null ? String(v) : "?";
}

// ── Gemini: generate structured tactical narrative ────────────────────────────
interface SetorAvaliacao {
  nota: number;       // 1-10
  comentario: string; // ~100 chars
}

interface Diagnostico {
  sintoma: string;   // o que está acontecendo
  causa: string;     // por quê
  solucao: string;   // ação prática
}

interface AiAnalysis {
  estiloAtaque:        string;        // prose, ~150 chars
  estiloDefesa:        string;        // prose, ~150 chars
  formacaoRecomendada: string;        // formação + motivo em prosa
  narrativaFortes:     string;        // 2-3 frases corridas sobre pontos fortes
  narrativaAtencao:    string;        // 2-3 frases corridas sobre o que preocupa
  diagnosticos:        Diagnostico[]; // causa → efeito → solução (estruturado)
  setores: {
    ataque:     SetorAvaliacao;
    meioCampo:  SetorAvaliacao;
    defesa:     SetorAvaliacao;
  };
  resumoTatico: string; // 3-4 frases conversacionais, tom de treinador humano
}

async function generateAiAnalysis(
  players: PlayerRow[],
  formation: string,
  attackRating: number,
  midfieldRating: number,
  defenseRating: number,
  overallRating: number,
): Promise<AiAnalysis | null> {
  const playerList = players
    .map(p =>
      `  - ${p.name} (${p.position}): OVR ${statLabel(p.overall)}, PAC ${statLabel(p.pace)}, SHO ${statLabel(p.shooting)}, PAS ${statLabel(p.passing)}, DRI ${statLabel(p.dribbling)}, DEF ${statLabel(p.defending)}, PHY ${statLabel(p.physical)}`,
    )
    .join("\n");

  const knowledgeContext = buildKnowledgeContext();

  const prompt = `Você é APOLO, analista tático especialista em eFootball Mobile. Pense como um treinador experiente conversando com um amigo — não como uma IA gerando relatório. Fale em português natural, direto, sem listas nem bullet points. Cada campo de texto é um parágrafo corrido.

${knowledgeContext}

=== TIME A ANALISAR ===
FORMAÇÃO: ${formation}
OVERALL DO TIME: ${overallRating}
RATING ATAQUE: ${attackRating} | MEIO-CAMPO: ${midfieldRating} | DEFESA: ${defenseRating}

JOGADORES (posição: OVR PAC SHO PAS DRI DEF PHY):
${playerList}

=== INSTRUÇÕES DE ANÁLISE ===
Identifique os padrões REAIS desse time — estilos de jogo por setor, desequilíbrios táticos, combinações que funcionam ou falham no eFootball. Seja específico: cite posições, estilos, e problemas concretos do jogo (dois laterais ofensivos, pivô sem chegadores, excesso de Controladores sem finalizador etc.).

Para cada problema, identifique: o que acontece em jogo (sintoma), por que acontece taticamente (causa), e o que o jogador deve fazer (solução prática e objetiva).

=== FORMATO DE RESPOSTA ===
Responda APENAS com JSON válido. Sem markdown, sem texto antes ou depois do JSON.

{
  "estiloAtaque": "frase corrida de 100-150 chars descrevendo como esse time ataca — mencione estilos de jogo e jogadores-chave",
  "estiloDefesa": "frase corrida de 100-150 chars sobre como esse time defende",
  "formacaoRecomendada": "formação + motivo em prosa natural, ex: '4-2-3-1, porque dois volantes cobrem os espaços que os laterais ofensivos abrem'",
  "narrativaFortes": "2-3 frases corridas sobre o que esse time faz bem — como um treinador apontando os trunfos, sem listas",
  "narrativaAtencao": "2-3 frases corridas sobre o que vai travar esse time em jogo — o problema real, não observações genéricas",
  "diagnosticos": [
    {"sintoma": "o que acontece em jogo", "causa": "por que acontece taticamente", "solucao": "ação prática e objetiva"},
    {"sintoma": "...", "causa": "...", "solucao": "..."}
  ],
  "setores": {
    "ataque": {"nota": 7, "comentario": "frase específica sobre o setor ofensivo"},
    "meioCampo": {"nota": 6, "comentario": "frase específica sobre o meio-campo"},
    "defesa": {"nota": 5, "comentario": "frase específica sobre a defesa"}
  },
  "resumoTatico": "3-4 frases no tom de um treinador conversando: começa pelo problema mais urgente, explica a causa, termina com a ação mais importante que o jogador deve tomar agora. Sem introduções genéricas tipo 'este time apresenta'. Vai direto."
}`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { maxOutputTokens: 8192 },
    });

    const raw = response.text ?? "";

    // Robustly extract the JSON object — find first { and last }
    const firstBrace = raw.indexOf("{");
    const lastBrace  = raw.lastIndexOf("}");
    if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
      console.error("[teams] Gemini returned no JSON object. Raw:", raw.slice(0, 200));
      return null;
    }
    const cleaned = raw.slice(firstBrace, lastBrace + 1);

    const parsed = JSON.parse(cleaned) as AiAnalysis;

    // Validate required shape
    if (!parsed.estiloAtaque) return null;
    if (!parsed.narrativaFortes) parsed.narrativaFortes = "";
    if (!parsed.narrativaAtencao) parsed.narrativaAtencao = "";
    if (!Array.isArray(parsed.diagnosticos)) parsed.diagnosticos = [];
    if (!parsed.setores) {
      parsed.setores = {
        ataque:    { nota: 5, comentario: "" },
        meioCampo: { nota: 5, comentario: "" },
        defesa:    { nota: 5, comentario: "" },
      };
    }
    return parsed;
  } catch (err) {
    console.error("[teams] Gemini generateAiAnalysis error:", err instanceof Error ? err.message : err);
    return null;
  }
}

// ── POST /api/teams/analysis ──────────────────────────────────────────────────
router.post("/teams/analysis", async (req, res): Promise<void> => {
  const parsed = AnalyzeTeamBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { playerIds, formation } = parsed.data;

  const players: PlayerRow[] = (
    await Promise.all(
      playerIds.map(id =>
        db
          .select({
            id:          playersTable.id,
            name:        playersTable.name,
            club:        playersTable.club,
            position:    playersTable.position,
            nationality: playersTable.nationality,
            age:         playersTable.age,
            jerseyNumber: playersTable.jerseyNumber,
            overall:     playerCardsTable.overall,
            pace:        playerCardsTable.pace,
            shooting:    playerCardsTable.shooting,
            passing:     playerCardsTable.passing,
            dribbling:   playerCardsTable.dribbling,
            defending:   playerCardsTable.defending,
            physical:    playerCardsTable.physical,
          })
          .from(playersTable)
          .leftJoin(
            playerCardsTable,
            and(
              eq(playerCardsTable.playerId, playersTable.id),
              eq(playerCardsTable.variant, "Base"),
            ),
          )
          .where(eq(playersTable.id, id))
          .limit(1)
          .then(r => r[0] ?? null),
      ),
    )
  ).filter(Boolean) as PlayerRow[];

  const attackers   = players.filter(p => ATTACKER_POSITIONS.includes(p.position));
  const midfielders = players.filter(p => MIDFIELDER_POSITIONS.includes(p.position));
  const defenders   = players.filter(p => DEFENDER_POSITIONS.includes(p.position));
  const keepers     = players.filter(p => KEEPER_POSITIONS.includes(p.position));

  const attackRating   = avg([...attackers.map(p => p.overall), ...midfielders.map(p => p.overall)]);
  const midfieldRating = avg(midfielders.map(p => p.overall));
  const defenseRating  = avg([...defenders.map(p => p.overall), ...keepers.map(p => p.overall)]);
  const overallRating  = avg(players.map(p => p.overall));
  const chemistryScore = Math.min(100, Math.round(
    (players.length >= 11 ? 50 : players.length * 4) + (overallRating - 70) * 2,
  ));

  // Heuristic fallback strengths/weaknesses (always generated)
  const strengths:      string[] = [];
  const weaknesses:     string[] = [];
  const recommendations: string[] = [];

  if (attackRating   >= 85) strengths.push("Ataque devastador com alta capacidade de gol");
  else if (attackRating < 78) weaknesses.push("Ataque abaixo da média — considere reforçar os atacantes");

  if (defenseRating  >= 85) strengths.push("Defesa sólida e organizada");
  else if (defenseRating < 78) weaknesses.push("Defesa vulnerável — precisa de zagueiros mais fortes");

  if (midfieldRating >= 85) strengths.push("Meio-campo criativo com excelente distribuição");
  else if (midfieldRating < 78) weaknesses.push("Meio-campo fraco — dificulta a construção de jogadas");

  if (players.some(p => p.pace     && p.pace     >= 90)) strengths.push("Velocidade explosiva em pelo menos um jogador");
  if (players.some(p => p.dribbling && p.dribbling >= 90)) strengths.push("Habilidade técnica excepcional no plantel");

  if (players.length < 11)
    recommendations.push(`Complete o elenco: faltam ${11 - players.length} jogador(es) para a formação ${formation}`);
  if (defenseRating < attackRating - 10)
    recommendations.push("Equilíbrio tático: reforce a defesa para maior solidez");
  if (overallRating < 82)
    recommendations.push("Eleve o nível geral: inclua jogadores com overall 85+");
  recommendations.push(`Formação ${formation} escolhida — explore variações para maximizar o potencial`);

  // Gemini AI analysis (non-blocking fallback: null on error)
  const aiAnalysis = await generateAiAnalysis(
    players, formation, attackRating, midfieldRating, defenseRating, overallRating,
  );

  res.json({
    overallRating,
    attackRating,
    midfieldRating,
    defenseRating,
    chemistryScore,
    strengths,
    weaknesses,
    recommendations,
    players,
    // Extended AI section (not in Zod schema but safe to send)
    aiAnalysis,
  });
});

// ── POST /api/teams/analyze-from-image ───────────────────────────────────────
// Sends a screenshot directly to Gemini and returns a full tactical AiAnalysis.
// No DB player lookup needed — the AI reads everything from the image itself.
router.post("/teams/analyze-from-image", async (req, res): Promise<void> => {
  const { imageBase64, mimeType } = req.body as {
    imageBase64?: string;
    mimeType?: string;
  };

  if (!imageBase64 || typeof imageBase64 !== "string") {
    res.status(400).json({ error: "imageBase64 is required" });
    return;
  }

  const imgMime = (mimeType as string) || "image/jpeg";
  const knowledgeContext = buildKnowledgeContext();

  const prompt = `Você é APOLO, analista tático especialista em eFootball Mobile. Você está olhando para uma captura de tela do time de um jogador. Leia tudo que estiver visível na imagem: nomes, posições, estilos de jogo, overalls, formação. Use essas informações para gerar uma análise tática completa.

Fale como um treinador experiente conversando com um amigo — em português natural, sem listas, sem bullet points. Cada campo de texto é um parágrafo corrido.

${knowledgeContext}

=== INSTRUÇÕES ===
1. Leia a imagem e identifique: formação, jogadores, posições, estilos de jogo visíveis, overalls.
2. Analise os padrões táticos reais: desequilíbrios, combinações que funcionam ou falham no eFootball.
3. Aponte problemas específicos do eFootball (dois laterais ofensivos, falta de pivô de pressão, excesso de Controladores, etc.) — não comente stats genericamente.
4. Para cada problema: o sintoma em jogo, a causa tática, a solução prática.
5. Avalie cada setor em nota 1-10.

=== FORMATO DE RESPOSTA ===
Responda APENAS com JSON válido. Sem markdown, sem texto antes ou depois.

{
  "formacaoDetectada": "formação lida da imagem, ex: 4-3-3 (ou null se não visível)",
  "estiloAtaque": "frase corrida 100-150 chars sobre como esse time ataca",
  "estiloDefesa": "frase corrida 100-150 chars sobre como esse time defende",
  "formacaoRecomendada": "formação + motivo em prosa natural",
  "narrativaFortes": "2-3 frases corridas sobre o que esse time faz bem, específico ao que você viu na imagem",
  "narrativaAtencao": "2-3 frases corridas sobre o problema real que vai travar esse time em jogo",
  "diagnosticos": [
    {"sintoma": "o que acontece em jogo", "causa": "por que acontece taticamente", "solucao": "ação prática e objetiva"},
    {"sintoma": "...", "causa": "...", "solucao": "..."}
  ],
  "setores": {
    "ataque": {"nota": 7, "comentario": "frase específica sobre o setor ofensivo"},
    "meioCampo": {"nota": 6, "comentario": "frase específica sobre o meio-campo"},
    "defesa": {"nota": 5, "comentario": "frase específica sobre a defesa"}
  },
  "resumoTatico": "3-4 frases no tom de treinador conversando — começa pelo problema mais urgente, explica a causa, termina com a ação mais importante. Sem introduções genéricas. Vai direto."
}`;

  // Wrap everything — including the outer guard — to ensure the response is
  // always JSON even when the Gemini SDK throws a GoogleGenerativeAIFetchError
  // whose .status property (e.g. 512 = gRPC UNKNOWN) would be picked up by
  // Express's default error handler and sent as a non-JSON plain-text response.
  try {
    let geminiResponse: Awaited<ReturnType<typeof ai.models.generateContent>>;
    try {
      geminiResponse = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{
          role: "user",
          parts: [
            { inlineData: { mimeType: imgMime, data: imageBase64 } },
            { text: prompt },
          ],
        }],
        config: {
          maxOutputTokens: 8192,
          // Limit thinking budget so image analysis doesn't exhaust the token
          // budget on reasoning before generating the actual JSON response.
          thinkingConfig: { thinkingBudget: 1024 },
        },
      });
    } catch (geminiErr) {
      // Gemini SDK errors carry a .status (HTTP/gRPC code) and .message.
      // We must catch here and re-throw as a plain Error so Express never
      // sees the .status property and returns a non-JSON response.
      const geminiMsg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
      const geminiStatus = (geminiErr as { status?: number }).status ?? 0;
      console.error(`[analyze-from-image] Gemini error status=${geminiStatus}:`, geminiMsg);

      // Give the user an actionable Portuguese message
      let userMsg = "A IA não conseguiu processar a imagem. Tente novamente.";
      if (geminiStatus === 429) userMsg = "Limite de requisições atingido — aguarde alguns segundos e tente novamente.";
      else if (geminiStatus === 400) userMsg = "Formato de imagem não suportado. Envie PNG, JPG ou WEBP.";
      else if (geminiMsg.toLowerCase().includes("size") || geminiMsg.toLowerCase().includes("large"))
        userMsg = "Imagem muito grande. Reduza o tamanho ou comprima o arquivo antes de enviar.";

      res.status(422).json({ error: userMsg, detail: geminiMsg });
      return;
    }

    const raw = geminiResponse.text ?? "";
    console.log("[analyze-from-image] raw (first 600):", raw.slice(0, 600));

    const firstBrace = raw.indexOf("{");
    const lastBrace  = raw.lastIndexOf("}");
    if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
      console.error("[analyze-from-image] no JSON found. raw:", raw.slice(0, 400));
      res.status(422).json({ error: "A IA respondeu mas não conseguiu gerar a análise em formato válido. Tente novamente com uma imagem mais nítida." });
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
    } catch (parseErr) {
      console.error("[analyze-from-image] JSON.parse failed:", parseErr);
      res.status(422).json({ error: "Erro ao interpretar resposta da IA. Tente novamente." });
      return;
    }

    // Build AiAnalysis from parsed response
    const setoresRaw = (parsed.setores ?? {}) as Record<string, { nota?: number; comentario?: string }>;
    const ataqueNota    = Number(setoresRaw.ataque?.nota    ?? 6);
    const meioNota      = Number(setoresRaw.meioCampo?.nota ?? 6);
    const defesaNota    = Number(setoresRaw.defesa?.nota    ?? 6);
    const overallNota   = (ataqueNota + meioNota + defesaNota) / 3;

    // Scale 1-10 → 60-100 (eFootball-style ratings)
    const scale = (n: number) => Math.round(60 + (n - 1) * (40 / 9));

    const aiAnalysis: AiAnalysis = {
      estiloAtaque:        String(parsed.estiloAtaque        ?? ""),
      estiloDefesa:        String(parsed.estiloDefesa        ?? ""),
      formacaoRecomendada: String(parsed.formacaoRecomendada ?? ""),
      narrativaFortes:     String(parsed.narrativaFortes     ?? ""),
      narrativaAtencao:    String(parsed.narrativaAtencao    ?? ""),
      diagnosticos: Array.isArray(parsed.diagnosticos) ? parsed.diagnosticos as AiAnalysis["diagnosticos"] : [],
      setores: {
        ataque:    { nota: ataqueNota, comentario: String(setoresRaw.ataque?.comentario    ?? "") },
        meioCampo: { nota: meioNota,   comentario: String(setoresRaw.meioCampo?.comentario ?? "") },
        defesa:    { nota: defesaNota, comentario: String(setoresRaw.defesa?.comentario    ?? "") },
      },
      resumoTatico: String(parsed.resumoTatico ?? ""),
    };

    res.json({
      overallRating:  scale(overallNota),
      attackRating:   scale(ataqueNota),
      midfieldRating: scale(meioNota),
      defenseRating:  scale(defesaNota),
      chemistryScore: scale(overallNota),
      strengths:      [],
      weaknesses:     [],
      recommendations: [],
      players:        [],
      formation:      typeof parsed.formacaoDetectada === "string" ? parsed.formacaoDetectada : null,
      aiAnalysis,
    });
  } catch (err) {
    // Outer catch: should never reach here, but guarantees a JSON response
    const msg = err instanceof Error ? err.message : "Unknown error";
    console.error("[analyze-from-image] unexpected error:", msg);
    res.status(500).json({ error: "Erro inesperado ao analisar imagem. Tente novamente." });
  }
});

// ── POST /api/teams/analyze-screenshot ────────────────────────────────────────
// Accepts a base64 team screenshot and returns detected formation + player names.
router.post("/teams/analyze-screenshot", async (req, res): Promise<void> => {
  const { imageBase64, mimeType } = req.body as {
    imageBase64?: string;
    mimeType?: string;
  };

  if (!imageBase64 || typeof imageBase64 !== "string") {
    res.status(400).json({ error: "imageBase64 is required" });
    return;
  }

  const imgMime = (mimeType as string) || "image/jpeg";

  const prompt = `You are analyzing an eFootball 2026 screenshot showing a squad or team lineup screen.

Extract all visible player information and return ONLY a JSON object (no markdown fences):

{
  "formation": "detected formation string like 4-3-3 or 4-2-3-1 (or null if not visible)",
  "extractedPlayers": [
    { "name": "player name exactly as shown", "position": "position code" }
  ]
}

Use ONLY these position codes: CF, SS, LWF, RWF, AMF, CMF, DMF, LMF, RMF, CB, LB, RB, GK
If position is unclear, use the closest match.
Include ALL visible players, even if name is partially obscured.
If no players are visible, return an empty array.
Return ONLY the JSON object.`;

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
      // 8192 tokens: gemini-2.5-flash uses thinking tokens by default which eat
      // into the output budget — 2048 was leaving only ~200 tokens for the JSON
      // itself, causing truncation and parse failures.
      config: { maxOutputTokens: 8192 },
    });

    const raw = response.text ?? "";

    // ── Temporary debug log ───────────────────────────────────────────────────
    console.log("[screenshot] raw Gemini response (first 800 chars):", raw.slice(0, 800));
    // ─────────────────────────────────────────────────────────────────────────

    // Robust extraction: find the outermost { ... } block, same as generateAiAnalysis.
    // This handles Gemini prepending prose or wrapping in markdown code fences.
    const firstBrace = raw.indexOf("{");
    const lastBrace  = raw.lastIndexOf("}");

    if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
      console.error("[screenshot] no JSON object found in response. raw:", raw.slice(0, 400));
      res.status(422).json({ error: "Could not parse AI response — no JSON object found", raw: raw.slice(0, 500) });
      return;
    }

    const cleaned = raw.slice(firstBrace, lastBrace + 1);

    let parsed: { formation?: string | null; extractedPlayers?: { name: string; position: string }[]; players?: { name: string; position: string }[] };
    try {
      parsed = JSON.parse(cleaned) as typeof parsed;
    } catch (parseErr) {
      console.error("[screenshot] JSON.parse failed:", parseErr instanceof Error ? parseErr.message : parseErr);
      console.error("[screenshot] cleaned snippet:", cleaned.slice(0, 400));
      res.status(422).json({ error: "Could not parse AI response", raw: raw.slice(0, 500) });
      return;
    }

    console.log("[screenshot] parsed formation:", parsed.formation);
    console.log("[screenshot] parsed extractedPlayers count:", (parsed.extractedPlayers ?? parsed.players ?? []).length);

    // Accept either "extractedPlayers" or "players" as the array key
    const rawPlayers = Array.isArray(parsed.extractedPlayers)
      ? parsed.extractedPlayers
      : Array.isArray(parsed.players)
        ? parsed.players
        : [];

    const extractedPlayers = rawPlayers.filter(p => p.name && typeof p.name === "string");

    res.json({
      formation: parsed.formation ?? null,
      extractedPlayers,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: `Screenshot analysis failed: ${msg}` });
  }
});

export default router;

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
  estiloAtaque:        string;        // ~150 chars
  estiloDefesa:        string;        // ~150 chars
  formacaoRecomendada: string;        // formação + motivo (~120 chars)
  pontosFortes:        string[];      // 3-4 itens específicos
  pontosAtencao:       string[];      // 3-4 diagnósticos concretos
  diagnosticos:        Diagnostico[]; // causa → efeito → solução
  setores: {
    ataque:     SetorAvaliacao;
    meioCampo:  SetorAvaliacao;
    defesa:     SetorAvaliacao;
  };
  resumoTatico: string; // 3-4 frases, tom de treinador humano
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

  const prompt = `Você é APOLO, um analista tático especialista em eFootball Mobile. Pense como um técnico experiente que conhece profundamente o funcionamento do jogo — não como uma IA genérica. Sua análise deve soar como um treinador humano conversando com o jogador: identifica o problema real, explica a causa, e dá uma ação concreta.

${knowledgeContext}

=== TIME A ANALISAR ===
FORMAÇÃO: ${formation}
OVERALL DO TIME: ${overallRating}
RATING ATAQUE: ${attackRating} | MEIO-CAMPO: ${midfieldRating} | DEFESA: ${defenseRating}

JOGADORES (posição: OVR PAC SHO PAS DRI DEF PHY):
${playerList}

=== O QUE ANALISAR ===
1. Identifique os padrões táticos reais desse time: tipos de estilos de jogo, distribuição de perfis por setor.
2. Aponte problemas ESPECÍFICOS do eFootball (dois laterais ofensivos, pivô sem chegadores, falta de Ala Produtiva, etc.) — não comente stats genericamente.
3. Para cada problema encontrado, explique: qual é o sintoma em jogo, qual é a causa tática, e qual é a solução prática.
4. Avalie cada setor (ataque/meio/defesa) numa escala de 1 a 10 e escreva um comentário específico sobre aquele setor.
5. O "resumoTatico" deve ter 3-4 frases no tom de um técnico humano: parte do diagnóstico mais urgente, explica a causa, e termina com a ação prioritária.

=== FORMATO DE RESPOSTA ===
Responda APENAS com JSON válido. Sem markdown, sem texto antes ou depois.

Estrutura exata:
{
  "estiloAtaque": "como esse time ataca — 120-150 chars, específico, mencione os jogadores-chave ou estilos identificados",
  "estiloDefesa": "como esse time defende — 120-150 chars, específico",
  "formacaoRecomendada": "ex: 4-2-1-3 — porque equilibra os laterais ofensivos com dois volantes de cobertura",
  "pontosFortes": ["ponto forte específico com nome/posição se relevante", "ponto forte 2", "ponto forte 3"],
  "pontosAtencao": ["problema concreto do eFootball com contexto", "problema 2", "problema 3"],
  "diagnosticos": [
    {"sintoma": "o que acontece em jogo", "causa": "por que acontece taticamente", "solucao": "ação prática e específica"},
    {"sintoma": "...", "causa": "...", "solucao": "..."}
  ],
  "setores": {
    "ataque": {"nota": 7, "comentario": "comentário específico sobre o setor ofensivo desse time"},
    "meioCampo": {"nota": 6, "comentario": "comentário específico sobre o meio-campo"},
    "defesa": {"nota": 5, "comentario": "comentário específico sobre a defesa"}
  },
  "resumoTatico": "3-4 frases no tom de treinador humano. Vai direto ao problema principal. Explica a causa. Termina com a ação mais importante que o jogador deve tomar agora."
}

Preencha com os valores reais desse time. Seja específico — mencione posições, estilos de jogo identificados, e padrões do eFootball.`;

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
    if (!parsed.estiloAtaque || !Array.isArray(parsed.pontosFortes)) return null;
    if (!Array.isArray(parsed.pontosAtencao)) parsed.pontosAtencao = [];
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

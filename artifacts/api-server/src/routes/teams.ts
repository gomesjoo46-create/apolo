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
  playingStyle: string | null;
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
    .map(p => {
      const style = p.playingStyle?.trim() || "—";
      return `  - ${p.name} (${p.position}) [${style}]: OVR ${statLabel(p.overall)}, PAC ${statLabel(p.pace)}, SHO ${statLabel(p.shooting)}, PAS ${statLabel(p.passing)}, DRI ${statLabel(p.dribbling)}, DEF ${statLabel(p.defending)}, PHY ${statLabel(p.physical)}`;
    })
    .join("\n");

  const knowledgeContext = buildKnowledgeContext();

  const prompt = `Você é APOLO. Analisa o time de um amigo que joga eFootball — como alguém que joga muito e entende do jogo, não como professor nem como locutor esportivo.

Tom: direto, frases curtas, linguagem cotidiana de quem joga. Sem gírias forçadas. Sem entusiasmo artificial. Sem introduções genéricas. Vai direto no que importa.

${knowledgeContext}

=== TIME A ANALISAR ===
FORMAÇÃO: ${formation}
OVERALL: ${overallRating} | ATAQUE: ${attackRating} | MEIO: ${midfieldRating} | DEFESA: ${defenseRating}

JOGADORES (posição [estilo de jogo]: OVR PAC SHO PAS DRI DEF PHY):
${playerList}

⚠ REGRA CRÍTICA — estilos de jogo:
Os estilos entre colchetes são os ÚNICOS confirmados pelo banco de dados.
- Se o estilo é "—", esse jogador não tem estilo registrado. NÃO invente um para ele.
- Só mencione combinações problemáticas (ex: "dois Destruidores", "dois Laterais Ofensivos") se os dados confirmarem explicitamente.
- Nunca assuma estilo com base em posição, stats ou nome do jogador.

=== O QUE FAZER ===
Identifique os padrões reais desse time. Use apenas os estilos confirmados acima. Para cada problema identificado: o que acontece em jogo, por que, e o que fazer.

=== FORMATO ===
Só JSON válido. Sem markdown.

{
  "estiloAtaque": "uma frase curta sobre como esse time ataca — cite estilos de jogo e jogadores que fazem a diferença",
  "estiloDefesa": "uma frase curta sobre como esse time defende — seja específico",
  "formacaoRecomendada": "formação recomendada + motivo objetivo em uma frase",
  "narrativaFortes": "2-3 frases sobre o que esse time faz bem — específico, sem elogios genéricos",
  "narrativaAtencao": "2-3 frases sobre o problema que vai aparecer em jogo — direto na causa real",
  "diagnosticos": [
    {"sintoma": "o que acontece em jogo", "causa": "por que acontece", "solucao": "o que fazer — objetivo"},
    {"sintoma": "...", "causa": "...", "solucao": "..."}
  ],
  "setores": {
    "ataque": {"nota": 7, "comentario": "uma frase específica sobre o ataque"},
    "meioCampo": {"nota": 6, "comentario": "uma frase específica sobre o meio"},
    "defesa": {"nota": 5, "comentario": "uma frase específica sobre a defesa"}
  },
  "resumoTatico": "3-4 frases. Começa pelo problema mais urgente. Explica por que acontece em jogo. Termina com a ação mais importante. Sem rodeios."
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
            overall:      playerCardsTable.overall,
            pace:         playerCardsTable.pace,
            shooting:     playerCardsTable.shooting,
            passing:      playerCardsTable.passing,
            dribbling:    playerCardsTable.dribbling,
            defending:    playerCardsTable.defending,
            physical:     playerCardsTable.physical,
            playingStyle: playerCardsTable.playingStyle,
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

  const prompt = `Você é APOLO. Está olhando para um print do time de um amigo no eFootball. Leia tudo que aparecer na imagem: nomes, posições, estilos de jogo, overalls, formação.

Tom: direto, frases curtas, linguagem cotidiana de quem joga o jogo. Não é professor, não é locutor, não usa gírias forçadas. Fala o que é, explica por que acontece em jogo, diz o que fazer.

${knowledgeContext}

=== O QUE FAZER ===
Leia a imagem. Identifique formação, jogadores, posições, estilos visíveis. Analise os padrões reais: desequilíbrios táticos, combinações que funcionam ou falham no eFootball. Para cada problema: o que acontece em jogo, por que, e o que fazer. Avalie cada setor de 1 a 10.

=== FORMATO ===
Só JSON válido. Sem markdown.

{
  "formacaoDetectada": "formação lida da imagem, ex: 4-3-3 (ou null se não visível)",
  "estiloAtaque": "uma frase curta sobre como esse time ataca — específico ao que você viu",
  "estiloDefesa": "uma frase curta sobre como esse time defende — específico",
  "formacaoRecomendada": "formação recomendada + motivo em uma frase objetiva",
  "narrativaFortes": "2-3 frases sobre o que esse time faz bem — específico ao print, sem elogios genéricos",
  "narrativaAtencao": "2-3 frases sobre o problema que vai aparecer em jogo — direto na causa",
  "diagnosticos": [
    {"sintoma": "o que acontece em jogo", "causa": "por que acontece", "solucao": "o que fazer"},
    {"sintoma": "...", "causa": "...", "solucao": "..."}
  ],
  "setores": {
    "ataque": {"nota": 7, "comentario": "uma frase específica sobre o ataque"},
    "meioCampo": {"nota": 6, "comentario": "uma frase específica sobre o meio"},
    "defesa": {"nota": 5, "comentario": "uma frase específica sobre a defesa"}
  },
  "resumoTatico": "3-4 frases. Começa pelo problema mais urgente. Explica por que acontece. Termina com a ação mais importante. Sem rodeios."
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

// ── POST /api/teams/chat — conversa tática multi-turno com APOLO ─────────────
router.post("/teams/chat", async (req, res): Promise<void> => {
  const { playerIds, formation, history, message, userName, playerContext } = req.body as {
    playerIds?: number[];
    formation?: string;
    history?: { role: "user" | "model"; text: string }[];
    message?: string;
    userName?: string;
    playerContext?: string; // contexto pré-montado (fluxo de print via IA)
  };

  if (!message?.trim()) {
    res.status(400).json({ error: "message é obrigatório" });
    return;
  }

  // Se o cliente já enviou um contexto de jogadores (fluxo de screenshot), usa direto.
  // Caso contrário, carrega do banco via playerIds.
  let playerList: string;
  if (playerContext && typeof playerContext === "string" && playerContext.trim()) {
    playerList = playerContext.trim();
  } else if (Array.isArray(playerIds) && playerIds.length > 0) {
    const players = (await Promise.all(
      playerIds.slice(0, 11).map(id =>
        db
          .select({
            name:         playersTable.name,
            position:     playersTable.position,
            overall:      playerCardsTable.overall,
            playingStyle: playerCardsTable.playingStyle,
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
    )).filter(Boolean);

    playerList = players
      .map(p => {
        const style = p.playingStyle?.trim() || "—";
        return `  - ${p.name} (${p.position}) [${style}]: OVR ${p.overall ?? "?"}`;
      })
      .join("\n");
  } else {
    playerList = "  (nenhum jogador selecionado)";
  }

  const knowledgeContext = buildKnowledgeContext();

  const systemInstruction = `Você é APOLO. Está conversando com ${userName?.trim() || "o jogador"} sobre o time dele no eFootball.

TIME ATUAL:
Formação: ${formation || "não definida"}
Jogadores (posição [estilo]):
${playerList || "  (nenhum jogador selecionado)"}

${knowledgeContext}

REGRA CRÍTICA — estilos:
Os estilos entre colchetes são os ÚNICOS confirmados. Se o estilo é "—", não assuma nada.
Só mencione "dois Destruidores", "Lateral Ofensivo" etc. se os dados confirmarem.

Comportamento:
- Tom de quem joga muito. Direto, frases curtas, sem artificialismo.
- Quando o problema é claro, dê a solução concreta (posição, estilo, formação).
- Se descrito um sintoma (tomando gols, não faz gols, não segura resultado), identifique a causa tática com base nos dados reais.
- Faça uma pergunta quando precisar de mais contexto.
- Máximo de 3-4 frases por resposta.`;

  const contents = [
    ...(history ?? []).map(m => ({ role: m.role, parts: [{ text: m.text }] })),
    { role: "user" as const, parts: [{ text: message.trim() }] },
  ];

  try {
    const raw = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      config: { systemInstruction, maxOutputTokens: 512, temperature: 0.75 },
      contents,
    });
    const text = (raw.candidates?.[0]?.content?.parts?.[0] as { text?: string })?.text?.trim()
      ?? "Tive um problema na resposta. Tenta de novo.";
    res.json({ response: text });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown";
    res.status(500).json({ error: `Chat error: ${msg}` });
  }
});

export default router;

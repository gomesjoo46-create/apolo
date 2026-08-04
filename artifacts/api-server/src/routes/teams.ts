import { Router } from "express";
import { eq, and, sql, isNotNull } from "drizzle-orm";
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

// ── Carrega imagens de referência de todos os jogadores cadastrados ───────────
// Usadas na análise de prints para identificação visual confiável.
async function loadPlayerReferences(): Promise<{ name: string; position: string; imageBase64: string }[]> {
  const rows = await db
    .select({
      name:           playersTable.name,
      position:       playersTable.position,
      referenceImage: playersTable.referenceImage,
    })
    .from(playersTable)
    .where(isNotNull(playersTable.referenceImage))
    .limit(40); // cap razoável para evitar payloads gigantes

  return rows
    .filter(r => r.referenceImage && typeof r.referenceImage === "string")
    .map(r => {
      // Suporta tanto raw base64 quanto data URL (data:image/...;base64,...)
      const raw = r.referenceImage!;
      const base64 = raw.includes(",") ? raw.split(",")[1]! : raw;
      return { name: r.name, position: r.position, imageBase64: base64 };
    });
}

// ── Helpers para busca fuzzy de jogadores no DB ───────────────────────────────
// Tenta casar o nome lido da imagem com jogadores do banco de dados.
// Retorna o mapeamento nome → estilo de jogo confirmado (ou null se não encontrado).
async function lookupPlayerStylesFromImage(
  names: string[],
): Promise<Map<string, { position: string; overall: number | null; playingStyle: string | null }>> {
  const result = new Map<string, { position: string; overall: number | null; playingStyle: string | null }>();
  if (!names.length) return result;

  // Para cada nome tenta: match exato → sobrenome → parcial
  await Promise.all(names.map(async (raw) => {
    if (!raw || typeof raw !== "string") return;
    const clean = raw.trim();
    if (!clean) return;

    // Tenta sobrenome (última palavra) e nome completo
    const lastName = clean.split(/\s+/).pop() ?? clean;

    const rows = await db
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
      .where(
        sql`LOWER(${playersTable.name}) = LOWER(${clean})
            OR LOWER(${playersTable.name}) LIKE ${"%" + lastName.toLowerCase() + "%"}`,
      )
      .limit(3);

    if (rows.length > 0) {
      // Prefere match exato ao parcial
      const exact = rows.find(r => r.name.toLowerCase() === clean.toLowerCase()) ?? rows[0];
      result.set(clean, {
        position:     exact.position,
        overall:      exact.overall ?? null,
        playingStyle: exact.playingStyle ?? null,
      });
    }
  }));

  return result;
}

// ── POST /api/teams/analyze-from-image ───────────────────────────────────────
// 1. Extrai nomes/posições visíveis na imagem (chamada rápida sem thinking).
// 2. Busca os jogadores no banco para confirmar estilos de jogo reais.
// 3. Envia imagem + estilos confirmados para análise tática completa.
router.post("/teams/analyze-from-image", async (req, res): Promise<void> => {
  const { imageBase64, mimeType, benchImages } = req.body as {
    imageBase64?: string;
    mimeType?: string;
    benchImages?: { imageBase64?: string; mimeType?: string }[];
  };

  if (!imageBase64 || typeof imageBase64 !== "string") {
    res.status(400).json({ error: "imageBase64 is required" });
    return;
  }

  // Prints opcionais dos bancos de reservas (máx. 2)
  const benches = (Array.isArray(benchImages) ? benchImages : [])
    .filter(b => b?.imageBase64 && typeof b.imageBase64 === "string")
    .slice(0, 2)
    .map(b => ({ data: b.imageBase64 as string, mime: b.mimeType || "image/jpeg" }));

  const imgMime = (mimeType as string) || "image/jpeg";
  const knowledgeContext = buildKnowledgeContext();

  // ── Pré-Etapa 1: carrega imagens de referência cadastradas no banco ───────────
  const references = await loadPlayerReferences();
  const hasRefs = references.length > 0;

  // ── Etapa 1: identificação de jogadores ──────────────────────────────────────
  // Se há imagens de referência: identificação visual confiável (refs + OCR).
  // Se não há referências: OCR puro (copia texto da interface, sem usar conhecimento).
  let visiblePlayers: { name: string; position: string; visibleStyle?: string; squad: "titular" | "reserva" }[] = [];
  let extractedFormation: string | null = null;
  try {
    type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
    const parts: Part[] = [];

    if (hasRefs) {
      // Imagens de referência primeiro, cada uma com seu rótulo
      for (const ref of references) {
        parts.push({ inlineData: { mimeType: "image/jpeg", data: ref.imageBase64 } });
        parts.push({ text: `⬆️ IMAGEM DE REFERÊNCIA: ${ref.name} (${ref.position})` });
      }
    }

    // Print do time titular
    parts.push({ inlineData: { mimeType: imgMime, data: imageBase64 } });
    parts.push({ text: "⬆️ PRINT 1: TIME TITULAR" });

    // Prints opcionais dos bancos de reservas
    benches.forEach((b, i) => {
      parts.push({ inlineData: { mimeType: b.mime, data: b.data } });
      parts.push({ text: `⬆️ PRINT ${i + 2}: BANCO DE RESERVAS ${i + 1}` });
    });

    const squadFieldNote = `
Cada jogador deve ter o campo "squad": "titular" se aparece no PRINT 1 (time titular), ou "reserva" se aparece em um print de banco de reservas.`;

    const extractPrompt = hasRefs
      ? `⬆️ ESTES SÃO OS PRINTS DO TIME A SER ANALISADO (titular${benches.length > 0 ? " + reservas" : ""}).

Acima você vê imagens de referência de jogadores cadastrados neste aplicativo, cada uma rotulada com o nome do jogador. Em seguida estão os prints do time no eFootball, rotulados (PRINT 1 = titular, demais = bancos de reservas).

TAREFA:
1. Leia a formação do texto da interface do PRINT 1.
2. Para cada jogador visível em qualquer print, verifique se ele corresponde visualmente a alguma imagem de referência.
   - Se houver correspondência visual clara e confiante → use o nome da referência.
   - Se não houver correspondência ou a confiança for baixa → leia o nome do texto escrito na interface.
   - Se não houver referência nem texto legível → omita esse jogador.
3. NUNCA invente um nome sem base em referência visual ou texto legível na tela.
${squadFieldNote}

Retorne SOMENTE JSON válido (sem markdown):
{
  "formation": "formação lida da tela ou null",
  "players": [
    { "name": "nome do jogador", "position": "CF/SS/LWF/RWF/AMF/CMF/DMF/LMF/RMF/CB/LB/RB/GK", "visibleStyle": "estilo se visível na tela ou null", "source": "reference|ocr", "squad": "titular|reserva" }
  ]
}`
      : `Você é um sistema de OCR (leitura óptica de caracteres). Sua única função é copiar texto visível na tela — você NÃO tem conhecimento de futebol e NÃO reconhece pessoas.

TAREFA: Leia a formação e os nomes escritos na interface destas capturas de tela do jogo eFootball (PRINT 1 = time titular; prints seguintes, se houver, = bancos de reservas).

REGRA ÚNICA E ABSOLUTA:
Você está copiando PIXELS DE TEXTO, não identificando atletas. Trate cada nome como se fosse uma sequência aleatória de letras que você nunca viu antes. Copie os caracteres exatos que formam o texto na tela — nada mais.

PROIBIÇÕES (qualquer violação invalida toda a resposta):
- PROIBIDO usar qualquer conhecimento sobre jogadores de futebol, clubes, seleções ou o jogo eFootball para preencher, completar ou corrigir um nome.
- PROIBIDO inferir um nome com base em aparência, pose, número de camisa, cor de uniforme ou qualquer elemento visual que não seja texto legível.
- PROIBIDO "adivinhar" o restante de um nome abreviado ou parcialmente visível. Se viu "Palh", retorne "Palh" — não "Palhinha".
- PROIBIDO incluir qualquer jogador cujo nome não esteja 100% legível como texto na tela.

SE TIVER DÚVIDA SOBRE UM NOME: omita esse jogador. É melhor retornar menos do que inventar.
${squadFieldNote}

Retorne SOMENTE JSON válido (sem markdown):
{
  "formation": "formação lida da tela ou null",
  "players": [
    { "name": "caracteres exatos do texto na tela", "position": "CF/SS/LWF/RWF/AMF/CMF/DMF/LMF/RMF/CB/LB/RB/GK", "visibleStyle": "texto do estilo se visível ou null", "squad": "titular|reserva" }
  ]
}`;

    parts.push({ text: extractPrompt });

    const extractResponse = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts }],
      config: { maxOutputTokens: 1500, thinkingConfig: { thinkingBudget: 0 } },
    });

    const rawExtract = extractResponse.text ?? "";
    const b1 = rawExtract.indexOf("{"); const b2 = rawExtract.lastIndexOf("}");
    if (b1 !== -1 && b2 > b1) {
      const ext = JSON.parse(rawExtract.slice(b1, b2 + 1)) as {
        formation?: string | null;
        players?: { name: string; position: string; visibleStyle?: string | null; squad?: string }[];
      };
      extractedFormation = ext.formation ?? null;
      visiblePlayers = (ext.players ?? [])
        .filter(p => p.name && typeof p.name === "string" && p.name.trim().length > 0)
        .map(p => ({
          name:         p.name.trim(),
          position:     p.position,
          visibleStyle: p.visibleStyle ?? undefined,
          squad:        (p.squad === "reserva" ? "reserva" : "titular") as "titular" | "reserva",
        }));
    }
  } catch {
    // Falha na extração — continua sem dados de jogadores (análise ainda funciona)
  }

  // ── Etapa 2: lookup no banco — confirma quais nomes são jogadores reais ───────
  const dbStyles = await lookupPlayerStylesFromImage(visiblePlayers.map(p => p.name));

  // Classifica cada jogador: confirmado pelo banco ou nome não reconhecido
  const classifiedPlayers = visiblePlayers.map(p => {
    const dbMatch = dbStyles.get(p.name);
    return {
      name:        p.name,
      position:    dbMatch?.position ?? p.position,
      overall:     dbMatch?.overall  ?? null,
      playingStyle: p.visibleStyle ?? dbMatch?.playingStyle ?? null,
      dbConfirmed: !!dbMatch,
      squad:       p.squad,
    };
  });

  const confirmedPlayers   = classifiedPlayers.filter(p => p.dbConfirmed);
  const unconfirmedPlayers = classifiedPlayers.filter(p => !p.dbConfirmed);
  const confirmedStarters  = confirmedPlayers.filter(p => p.squad === "titular");
  const confirmedReserves  = confirmedPlayers.filter(p => p.squad === "reserva");

  // Monta contexto APENAS com jogadores confirmados no banco — nomes não reconhecidos
  // são completamente omitidos do prompt para que a IA não os mencione nem invente contexto.
  const playerContextLines = confirmedPlayers.map(p => {
    const styleSource = p.visibleStyle
      ? `[estilo visível: ${p.visibleStyle}]`
      : p.playingStyle
        ? `[estilo DB: ${p.playingStyle}]`
        : "[estilo: NÃO CONFIRMADO]";
    const ovr = p.overall ? ` OVR ${p.overall}` : "";
    return `  - ${p.name} (${p.position})${ovr} ${styleSource}`;
  });

  // Informa apenas a QUANTIDADE de não-identificados, sem revelar os nomes inventados
  const unconfirmedNote = unconfirmedPlayers.length > 0
    ? `\nATENÇÃO: ${unconfirmedPlayers.length} jogador(es) aparece(m) no print mas o nome não foi identificado no banco de dados. NÃO mencione nenhum nome para eles. Na análise, diga apenas que há jogadores não cadastrados e peça ao usuário para informar quem são.\n`
    : "";

  const fmtLine = (p: typeof confirmedPlayers[number]) => {
    const styleSource = p.playingStyle ? `[estilo: ${p.playingStyle}]` : "[estilo: NÃO CONFIRMADO]";
    const ovr = p.overall ? ` OVR ${p.overall}` : "";
    return `  - ${p.name} (${p.position})${ovr} ${styleSource}`;
  };
  const startersBlock = confirmedStarters.length > 0
    ? `TIME TITULAR (confirmados no banco):\n${confirmedStarters.map(fmtLine).join("\n")}\n`
    : "";
  const reservesBlock = confirmedReserves.length > 0
    ? `\nRESERVAS QUE O USUÁRIO JÁ POSSUI (confirmados no banco — disponíveis para troca):\n${confirmedReserves.map(fmtLine).join("\n")}\n`
    : "";

  const playerBlock = playerContextLines.length > 0
    ? `${startersBlock}${reservesBlock}${unconfirmedNote}\n`
    : unconfirmedNote
      ? `(Nenhum jogador confirmado no banco ainda)\n${unconfirmedNote}\n`
      : "";

  const hasReserves = confirmedReserves.length > 0;

  const prompt = `Você é APOLO. Está olhando para prints do time de um amigo no eFootball (titular${benches.length > 0 ? " + bancos de reservas" : ""}).

${playerBlock}${knowledgeContext}

=== REGRAS ABSOLUTAS DE ANÁLISE — NUNCA QUEBRE ===
1. OS ÚNICOS JOGADORES QUE EXISTEM SÃO OS LISTADOS ACIMA. Não existe nenhum outro.
2. PROIBIDO mencionar qualquer nome de jogador que não esteja na lista acima. Zero exceções. Não mencione Koulibaly, James Rodríguez, Davies, Dest, Messi, Ronaldo, ou qualquer outro nome famoso que não esteja explicitamente na lista.
3. Se há jogadores não cadastrados (indicado na nota de ATENÇÃO acima): diga apenas "há X jogadores no seu time que não estão cadastrados aqui — me diz quem são pra eu analisar o time completo". Não invente quem são.
4. APENAS jogadores com estilo entre colchetes têm estilo confirmado.
5. Jogadores com [estilo: NÃO CONFIRMADO]: mencione o nome mas não atribua estilo.
6. NUNCA diga "você precisa de Destruidor/Lateral Ofensivo/etc." sem confirmação do banco.
7. PROIBIDO sugerir jogador que o usuário NÃO possui (nomes de fora das listas acima). ${hasReserves
    ? `Porém, os RESERVAS listados acima são do próprio usuário — USE-OS: toda solução deve ser uma troca concreta e nominal no formato "tire [titular X] e coloque [reserva Y] do seu banco", explicando por quê. Nunca descreva um problema de forma abstrata se existe um reserva listado que o resolva.`
    : `Soluções devem ser táticas (formação, posicionamento, ajuste de esquema). Se o usuário enviar também os prints dos bancos de reservas, você poderá sugerir trocas concretas com jogadores que ele já tem.`}

Tom: direto, frases curtas, linguagem cotidiana de quem joga o jogo.

=== O QUE FAZER ===
Analise com base APENAS nos jogadores confirmados listados. Avalie cada setor de 1 a 10.${hasReserves ? `
Para cada ponto fraco, verifique se algum RESERVA do usuário resolve — se sim, a solução DEVE nomear a troca exata (quem sai, quem entra do banco).` : ""}

=== FORMATO ===
Só JSON válido. Sem markdown.

{
  "formacaoDetectada": ${extractedFormation ? `"${extractedFormation}"` : "null"},
  "estiloAtaque": "baseado apenas em jogadores confirmados",
  "estiloDefesa": "baseado apenas em jogadores confirmados",
  "formacaoRecomendada": "formação + motivo em uma frase",
  "narrativaFortes": "2-3 frases sobre pontos fortes confirmados",
  "narrativaAtencao": "mencione jogadores não reconhecidos e peça confirmação do nome, além de outros pontos de atenção",
  "diagnosticos": [
    {"sintoma": "o que acontece", "causa": "por que (só dados confirmados)", "solucao": ${hasReserves ? `"troca concreta se houver reserva adequado: 'tire X, coloque Y do seu banco' — senão, ajuste tático"` : `"ajuste tático concreto"`}}
  ],
  "setores": {
    "ataque": {"nota": 7, "comentario": "frase específica"},
    "meioCampo": {"nota": 6, "comentario": "frase específica"},
    "defesa": {"nota": 5, "comentario": "frase específica"}
  },
  "resumoTatico": "3-4 frases. Se há jogadores não reconhecidos, começa pedindo que o usuário confirme os nomes para análise completa."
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
            ...benches.map(b => ({ inlineData: { mimeType: b.mime, data: b.data } })),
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
      // Retorna apenas jogadores confirmados no banco — não retorna nomes não reconhecidos
      players: confirmedPlayers.map(p => ({
        name:        p.name,
        position:    p.position,
        overall:     p.overall,
        playingStyle: p.playingStyle,
        squad:       p.squad,
      })),
      // Nomes lidos da imagem mas não encontrados no banco — frontend pode perguntar ao usuário
      unconfirmedNames: unconfirmedPlayers.map(p => ({ name: p.name, position: p.position })),
      formation: extractedFormation ?? (typeof parsed.formacaoDetectada === "string" ? parsed.formacaoDetectada : null),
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
  const { playerIds, formation, history, message, userName, playerContext, imageBase64, imageMimeType, benchImages } = req.body as {
    playerIds?: number[];
    formation?: string;
    history?: { role: "user" | "model"; text: string }[];
    message?: string;
    userName?: string;
    playerContext?: string;  // contexto pré-montado (fluxo de print via IA)
    imageBase64?: string;    // print do time — para o Gemini ver durante a conversa
    imageMimeType?: string;
    benchImages?: { imageBase64?: string; mimeType?: string }[]; // prints dos bancos de reservas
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

  const isInitMessage = message.trim() === "__APOLO_INIT__";

  const systemInstruction = `Você é APOLO — um amigo que joga eFootball em alto nível e adora falar de tática. Está conversando com ${userName?.trim() || "o cara"} sobre o time dele.

TIME ATUAL:
Formação: ${formation || "não definida"}
Jogadores confirmados no banco de dados (posição [estilo de jogo]):
${playerList || "  (nenhum jogador confirmado)"}

${knowledgeContext}

REGRAS ABSOLUTAS — NUNCA QUEBRE:
- NUNCA invente nem mencione nome de jogador que não está na lista acima. Zero. Se aparecer um nome no print que não está na lista, chame de "aquele jogador" ou "o cara da posição X" e PERGUNTE quem é. Exemplo: "Esse atacante que aparece no print, quem é? Não tenho ele cadastrado aqui."
- NUNCA tente identificar jogadores pelo rosto, aparência da carta, pose, número de camisa ou qualquer elemento visual. Você NÃO é sistema de reconhecimento facial. Seus "conhecimentos" sobre como jogadores famosos parecem são irrelevantes aqui — ignore completamente. Os únicos nomes válidos são os da lista confirmada acima ou nomes que o usuário te disse explicitamente no texto da conversa.
- NUNCA invente estilo de jogo. Só mencione estilo se estiver confirmado entre colchetes na lista acima.
- Se estilo é "—" ou "NÃO CONFIRMADO", ignore ou pergunte ao usuário qual é o estilo do jogador.
- Só mencione "Destruidor", "Lateral Ofensivo", etc. se o banco confirmar com esse nome exato.

PERSONALIDADE E TOM:
- Fala como amigo que joga muito: natural, às vezes com gíria leve ("mano", "cara", "boa", "esse time tá bom").
- NUNCA usa palavrão, xingamento ou linguagem ofensiva. Zero.
- NUNCA começa com "Entendi", "Certo", "Ok", "Claro" — vai direto ao ponto.
- NUNCA repete o problema que o usuário descreveu. Vai direto à causa e solução.
- É curioso e interessado: faz perguntas quando não tem informação suficiente.
  Exemplos: "Você joga mais no contra-ataque ou com posse?", "Qual posição tá te dando mais problema?", "Esse volante, ele tem estilo definido?"
- Varia o tamanho da resposta conforme o assunto: pergunta simples = resposta curta. Análise de time = pode desenvolver mais. Sem papo corrido desnecessário, mas sem cortar onde não devia.

COMO RESPONDER:
1. Se problema claro + estilos confirmados → diagnóstico direto + solução concreta. Se a lista acima tiver uma seção de RESERVAS, prefira sugerir uma troca nominal: "tire [titular X], coloque [reserva Y] do seu banco" — com o motivo. Senão, solução de formação, posição ou mudança tática.
2. Se estilos faltam ou há jogadores não reconhecidos → aponta o que sabe, PERGUNTA o que precisa. Uma pergunta por vez.
3. Sempre termina com algo que faz o cara querer continuar: uma mudança concreta OU uma pergunta que mostra que você quer entender o time.
4. Sem bullet points — só papo corrido natural.
5. NUNCA sugira um jogador que o usuário NÃO possui (fora da lista acima) — nem para comprar, buscar ou usar, nem por estilo genérico como "precisas de um Destruidor". Os RESERVAS listados são do usuário e PODEM (devem) ser sugeridos em trocas. Se não há reservas listados, foco total no time atual e convide o usuário a enviar também os prints dos bancos para você sugerir trocas.

${isInitMessage ? `
ABERTURA DA CONVERSA:
O usuário acabou de enviar o print do time. Esta é a primeira mensagem.
- Cumprimenta de forma natural como um amigo que acabou de ver o time: "E aí!", "Cara, que time!", "Deixa eu ver aqui..."
- Dá uma primeira impressão rápida: menciona algo concreto que você vê (formação, um jogador da lista, algo suspeito)
- Faz UMA pergunta direta sobre o objetivo: "Qual é o problema? Não faz gol? Toma no contra?" ou "O que você quer melhorar primeiro?"
- Sem formalidade. Tom de conversa real.
` : ""}`;

  // Para __APOLO_INIT__, usa mensagem de trigger interna
  const actualMessage = isInitMessage
    ? "Acabei de te enviar o print. Abre a conversa analisando o que você vê."
    : message.trim();


  // Se o print foi enviado, coloca a imagem no primeiro turno da conversa
  // para que o Gemini possa ver o time durante toda a sessão.
  const imageContextTurns: { role: "user" | "model"; parts: { text?: string; inlineData?: { mimeType: string; data: string } }[] }[] =
    imageBase64 && typeof imageBase64 === "string"
      ? [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: imageMimeType || "image/jpeg", data: imageBase64 } },
              ...(Array.isArray(benchImages) ? benchImages : [])
                .filter(b => b?.imageBase64 && typeof b.imageBase64 === "string")
                .slice(0, 2)
                .map(b => ({ inlineData: { mimeType: b.mimeType || "image/jpeg", data: b.imageBase64 as string } })),
              { text: "Estas são as capturas de tela do meu time no eFootball (titular e, se houver mais imagens, meus bancos de reservas). Analise o que está visível." },
            ],
          },
          {
            role: "model",
            parts: [{ text: "Certo, estou vendo o print do seu time. Pode me contar o problema." }],
          },
        ]
      : [];

  const contents = [
    ...imageContextTurns,
    ...(history ?? []).map(m => ({ role: m.role as "user" | "model", parts: [{ text: m.text }] })),
    { role: "user" as const, parts: [{ text: actualMessage }] },
  ];

  try {
    const raw = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      config: { systemInstruction, maxOutputTokens: 2500, temperature: 0.9 },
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

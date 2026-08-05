import { Router } from "express";
import { ai } from "@workspace/integrations-gemini-ai";
import { buildKnowledgeContext } from "../knowledge/efootball-knowledge";

const router = Router();

// ── Vídeos recomendados (YouTube/TikTok) ─────────────────────────────────────
interface VideoRec {
  platform: "youtube" | "tiktok";
  url: string;
  titulo: string;
  autor: string;
  motivo: string;
  thumb: string;
}

function extractYoutubeId(url: string): string | null {
  const m = url.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/,
  );
  return m ? m[1] : null;
}

async function fetchJson(url: string, timeoutMs = 8000): Promise<Record<string, unknown> | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) return null;
    return (await r.json()) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// O grounding do Google devolve URLs de redirecionamento — resolve para a URL real.
async function resolveRedirect(url: string): Promise<string> {
  if (!/^https:\/\/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect\//.test(url)) {
    return url;
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { redirect: "manual", signal: ctrl.signal });
    const loc = r.headers.get("location");
    return loc ?? url;
  } catch {
    return url;
  } finally {
    clearTimeout(t);
  }
}

// Valida cada vídeo sugerido pela IA via oEmbed (filtra links inexistentes)
// e resolve a capa (thumbnail) oficial.
async function validateVideos(
  candidates: { platform?: string; url?: string; motivo?: string }[],
): Promise<VideoRec[]> {
  const results = await Promise.all(
    candidates.slice(0, 10).map(async (c): Promise<VideoRec | null> => {
      if (!c.url || typeof c.url !== "string") return null;
      const motivo = typeof c.motivo === "string" ? c.motivo : "";
      const url = await resolveRedirect(c.url);
      if (/^https:\/\/(www\.)?tiktok\.com\//.test(url)) {
        const meta = await fetchJson(
          `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
        );
        const thumb = meta?.thumbnail_url;
        if (!meta || typeof thumb !== "string") return null;
        return {
          platform: "tiktok",
          url,
          titulo: typeof meta.title === "string" ? meta.title.slice(0, 120) : "Vídeo no TikTok",
          autor: typeof meta.author_name === "string" ? meta.author_name : "",
          motivo,
          thumb: `/api/tactics/thumb?src=${encodeURIComponent(thumb)}`,
        };
      }
      const id = extractYoutubeId(url);
      if (!id) return null;
      const watchUrl = `https://www.youtube.com/watch?v=${id}`;
      const meta = await fetchJson(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
      );
      if (!meta) return null;
      return {
        platform: "youtube",
        url: watchUrl,
        titulo: typeof meta.title === "string" ? meta.title.slice(0, 120) : "Vídeo no YouTube",
        autor: typeof meta.author_name === "string" ? meta.author_name : "",
        motivo,
        thumb: `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
      };
    }),
  );
  const seen = new Set<string>();
  return results.filter((v): v is VideoRec => {
    if (!v || seen.has(v.url)) return false;
    seen.add(v.url);
    return true;
  });
}

// Busca vídeos reais no YouTube/TikTok via Gemini + Google Search grounding.
async function searchVideos(descricao: string): Promise<VideoRec[]> {
  const prompt = `Pesquise no Google os melhores vídeos RECENTES (2025/2026) sobre táticas de eFootball para este estilo de jogo: "${descricao}".

Quero:
- 2 a 3 vídeos do YouTube (youtube.com/watch ou youtu.be)
- 1 a 2 vídeos do TikTok (tiktok.com/@usuario/video/...)

REGRAS:
- Apenas URLs REAIS que você encontrou na pesquisa. NUNCA invente URLs.
- Prefira vídeos em português; aceite inglês se forem muito bons.
- "motivo" = uma frase curta em português explicando por que vale assistir.

Retorne SOMENTE JSON:
{ "videos": [ { "platform": "youtube", "url": "...", "motivo": "..." } ] }`;
  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        maxOutputTokens: 4096,
        temperature: 0.3,
        tools: [{ googleSearch: {} }],
      },
    });
    const raw = (response.text ?? "").replace(/```(?:json)?/g, "");
    let candidates: { platform?: string; url?: string; motivo?: string }[] = [];
    const b1 = raw.indexOf("{");
    const b2 = raw.lastIndexOf("}");
    if (b1 !== -1 && b2 > b1) {
      try {
        const parsed = JSON.parse(raw.slice(b1, b2 + 1)) as {
          videos?: { platform?: string; url?: string; motivo?: string }[];
        };
        if (Array.isArray(parsed.videos)) candidates = parsed.videos;
      } catch {
        // cai no fallback por regex abaixo
      }
    }
    if (candidates.length === 0) {
      // Fallback: extrai URLs direto do texto (o modelo às vezes quebra o JSON)
      const urlRe =
        /https:\/\/(?:vertexaisearch\.cloud\.google\.com\/grounding-api-redirect\/[^\s"'\\,]+|(?:www\.)?youtube\.com\/watch\?v=[\w-]{11}[^\s"'\\,]*|youtu\.be\/[\w-]{11}[^\s"'\\,]*|(?:www\.)?tiktok\.com\/@[^\s"'\\,]+)/g;
      const urls = [...new Set(raw.match(urlRe) ?? [])];
      candidates = urls.map((url) => ({ url, motivo: "" }));
      console.log(`[tactics] video search: JSON parse fallback, ${urls.length} URLs via regex`);
    }
    // Complementa com os links reais dos resultados da pesquisa (grounding) —
    // o modelo às vezes inventa URLs, mas os metadados trazem os links verdadeiros.
    const chunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    for (const ch of chunks) {
      const uri = ch.web?.uri;
      const domain = ch.web?.domain ?? "";
      if (uri && /youtube\.com|youtu\.be|tiktok\.com/.test(domain)) {
        candidates.push({ url: uri, motivo: "" });
      }
    }
    const validated = await validateVideos(candidates);
    console.log(`[tactics] video search: ${candidates.length} candidates -> ${validated.length} validated`);
    return validated;
  } catch (err) {
    console.error("[tactics] video search error:", err instanceof Error ? err.message : err);
    return [];
  }
}

// ── GET /api/tactics/thumb ────────────────────────────────────────────────────
// Proxy de capas do TikTok (as URLs do CDN deles bloqueiam hotlink/expiram).
// Allowlist de domínios para evitar SSRF.
const THUMB_HOST_SUFFIXES = [
  ".tiktokcdn.com",
  ".tiktokcdn-us.com",
  ".tiktokcdn-eu.com",
];
function isAllowedThumbHost(host: string): boolean {
  const h = host.toLowerCase();
  return THUMB_HOST_SUFFIXES.some((s) => h.endsWith(s) || h === s.slice(1));
}
router.get("/tactics/thumb", async (req, res): Promise<void> => {
  const src = typeof req.query.src === "string" ? req.query.src : "";
  let host = "";
  try {
    const u = new URL(src);
    if (u.protocol !== "https:") throw new Error("bad protocol");
    host = u.hostname;
  } catch {
    res.status(400).json({ error: "URL inválida." });
    return;
  }
  if (!isAllowedThumbHost(host)) {
    res.status(403).json({ error: "Domínio não permitido." });
    return;
  }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    // redirect:"error" — nunca segue redirecionamentos (evita SSRF via redirect)
    const r = await fetch(src, { signal: ctrl.signal, redirect: "error" });
    clearTimeout(t);
    if (!r.ok || !r.body) {
      res.status(502).json({ error: "Não consegui carregar a imagem." });
      return;
    }
    const ct = r.headers.get("content-type") ?? "image/jpeg";
    if (!ct.startsWith("image/")) {
      res.status(502).json({ error: "Conteúdo inesperado." });
      return;
    }
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.byteLength > 5 * 1024 * 1024) {
      res.status(502).json({ error: "Imagem grande demais." });
      return;
    }
    res.setHeader("Content-Type", ct);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.end(buf);
  } catch {
    res.status(502).json({ error: "Não consegui carregar a imagem." });
  }
});

// ── POST /api/tactics/consultar ────────────────────────────────────────────────
// Recebe descrição do estilo de jogo do usuário e retorna recomendações táticas
// usando Gemini com Google Search grounding para buscar conteúdo atualizado.
router.post("/tactics/consultar", async (req, res): Promise<void> => {
  const { descricao, userName } = req.body as {
    descricao?: string;
    userName?: string;
  };

  if (!descricao || typeof descricao !== "string" || descricao.trim().length < 3) {
    res.status(400).json({ error: "Descreva seu estilo de jogo para receber recomendações." });
    return;
  }

  const knowledgeContext = buildKnowledgeContext();
  const nome = userName?.trim() || "você";

  const prompt = `Você é APOLO — especialista em eFootball 2025/2026. ${nome} quer dicas táticas baseadas no estilo de jogo dele.

ESTILO DESCRITO PELO USUÁRIO:
"${descricao.trim()}"

${knowledgeContext}

TAREFA:
Pesquise e analise informações atualizadas sobre táticas de eFootball compatíveis com esse estilo de jogo. Com base no que encontrar e no seu conhecimento:

1. Recomende a melhor formação para esse estilo
2. Explique quais estilos de jogo usar em cada posição-chave
3. Dê 2-3 dicas táticas concretas (como pressionar, como atacar, como defender)

TOM: direto, como um amigo que joga muito. Sem formalidade. Frases curtas.

Retorne JSON válido (sem texto fora do JSON):
{
  "formacaoRecomendada": "ex: 4-1-2-3",
  "motivoFormacao": "uma frase explicando por que essa formação",
  "estilosPorPosicao": [
    { "posicao": "CF", "estilo": "nome do estilo", "motivo": "por que" },
    { "posicao": "CMF", "estilo": "nome do estilo", "motivo": "por que" }
  ],
  "dicasTaticas": [
    "dica 1 concreta e direta",
    "dica 2 concreta e direta",
    "dica 3 concreta e direta"
  ],
  "resumo": "2-3 frases resumindo a estratégia no tom do APOLO"
}`;

  try {
    // Plano tático e busca de vídeos rodam em paralelo
    const [response, videos] = await Promise.all([
      ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          maxOutputTokens: 4096,
          temperature: 0.7,
          responseMimeType: "application/json",
        },
      }),
      searchVideos(descricao.trim()),
    ]);
    let raw = response.text ?? "";

    const b1 = raw.indexOf("{"); const b2 = raw.lastIndexOf("}");
    if (b1 === -1 || b2 <= b1) {
      // Se não veio JSON, tenta extrair bloco de código markdown
      const mdMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (mdMatch) raw = mdMatch[1].trim();
      else {
        res.status(422).json({ error: "Não consegui gerar recomendações. Tente descrever seu estilo com mais detalhes." });
        return;
      }
    }

    const jsonStr = b1 !== -1 && b2 > b1 ? raw.slice(b1, b2 + 1) : raw;
    const parsed = JSON.parse(jsonStr) as {
      formacaoRecomendada?: string;
      motivoFormacao?: string;
      estilosPorPosicao?: { posicao: string; estilo: string; motivo: string }[];
      dicasTaticas?: string[];
      resumo?: string;
    };

    res.json({
      formacaoRecomendada: parsed.formacaoRecomendada ?? "4-1-2-3",
      motivoFormacao:      parsed.motivoFormacao      ?? "",
      estilosPorPosicao:   parsed.estilosPorPosicao   ?? [],
      dicasTaticas:        parsed.dicasTaticas         ?? [],
      resumo:              parsed.resumo               ?? "",
      videos,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown";
    console.error("[tactics] error:", msg);
    res.status(500).json({ error: "Erro ao buscar informações táticas." });
  }
});

export default router;

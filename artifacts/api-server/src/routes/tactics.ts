import { Router } from "express";
import { ai } from "@workspace/integrations-gemini-ai";
import { buildKnowledgeContext } from "../knowledge/efootball-knowledge";

const router = Router();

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
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { maxOutputTokens: 4096, temperature: 0.7 },
    });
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
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown";
    console.error("[tactics] error:", msg);
    res.status(500).json({ error: "Erro ao buscar informações táticas." });
  }
});

export default router;

import React, { useState } from "react";
import { Search, Lightbulb, Target, ChevronRight, Loader2, BookOpen, Youtube } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;

interface EstiloPosicao {
  posicao: string;
  estilo: string;
  motivo: string;
}

interface Fonte {
  titulo: string;
  tipo: string;
}

interface TacticalResult {
  formacaoRecomendada: string;
  motivoFormacao: string;
  estilosPorPosicao: EstiloPosicao[];
  dicasTaticas: string[];
  resumo: string;
  fontes: Fonte[];
}

const EXEMPLOS = [
  "Jogo no contra-ataque, tenho atacantes rápidos e prefiro explodir na transição",
  "Gosto de posse de bola e construção desde a defesa, time paciente",
  "Ataque direto no poste, bola longa pro centroavante forte",
  "Pressão alta, jogo intenso, recupero a bola no campo adversário",
  "Defendo com bloco baixo e saio no contra-ataque pelas pontas",
];

export default function InformacaoTatica() {
  const { user } = useAuth();
  const [descricao, setDescricao] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TacticalResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const firstName = (user as { name?: string; username?: string } | null)?.name?.split(" ")[0]
                 ?? (user as { name?: string; username?: string } | null)?.username
                 ?? "";

  async function handleConsultar() {
    if (!descricao.trim() || loading) return;
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const resp = await fetch(api("/tactics/consultar"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          descricao: descricao.trim(),
          userName: firstName || undefined,
        }),
      });
      const data = await resp.json() as TacticalResult & { error?: string };
      if (!resp.ok || data.error) {
        setError(data.error ?? "Erro ao buscar recomendações.");
        return;
      }
      setResult(data);
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto w-full space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-1">Informação Tática</h1>
        <p className="text-muted-foreground text-sm">
          Descreva como você joga e a APOLO pesquisa as melhores táticas para o seu estilo.
        </p>
      </div>

      {/* Input box */}
      <div className="bg-card border border-card-border rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <Search className="w-4 h-4 text-primary" />
          Como você joga?
        </div>

        <textarea
          value={descricao}
          onChange={e => setDescricao(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && e.ctrlKey) void handleConsultar();
          }}
          placeholder="Ex: gosto de jogar no contra-ataque, tenho atacantes rápidos nas pontas e um centroavante forte..."
          rows={3}
          className="w-full bg-background border border-card-border rounded-lg px-4 py-3 text-sm text-white placeholder-muted-foreground focus:outline-none focus:border-primary/50 resize-none transition-colors"
        />

        {/* Exemplos rápidos */}
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Exemplos:</p>
          <div className="flex flex-wrap gap-2">
            {EXEMPLOS.map((ex, i) => (
              <button
                key={i}
                onClick={() => setDescricao(ex)}
                className="text-xs px-3 py-1.5 rounded-full border border-card-border text-muted-foreground hover:text-white hover:border-primary/40 transition-colors"
              >
                {ex.length > 45 ? ex.slice(0, 45) + "…" : ex}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => void handleConsultar()}
          disabled={!descricao.trim() || loading}
          className="w-full py-3 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-40 text-black font-semibold text-sm transition-colors flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Pesquisando táticas…
            </>
          ) : (
            <>
              <Search className="w-4 h-4" />
              Buscar Recomendações
            </>
          )}
        </button>

        {loading && (
          <p className="text-xs text-center text-muted-foreground animate-pulse">
            A APOLO está pesquisando informações táticas para o seu estilo…
          </p>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-sm text-red-400">
          {error}
        </div>
      )}

      {/* Resultado */}
      {result && (
        <div className="space-y-4 animate-in fade-in duration-300">

          {/* Resumo APOLO */}
          <div className="bg-primary/10 border border-primary/30 rounded-xl p-5">
            <div className="flex items-center gap-2 mb-3 text-primary font-semibold text-sm">
              <Lightbulb className="w-4 h-4" />
              APOLO diz
            </div>
            <p className="text-white text-sm leading-relaxed">{result.resumo}</p>
          </div>

          {/* Formação */}
          <div className="bg-card border border-card-border rounded-xl p-5">
            <div className="flex items-center gap-2 mb-3">
              <Target className="w-4 h-4 text-primary" />
              <span className="font-semibold text-white text-sm">Formação Recomendada</span>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-4xl font-bold font-mono text-primary tracking-widest">
                {result.formacaoRecomendada}
              </span>
              <p className="text-sm text-muted-foreground flex-1">{result.motivoFormacao}</p>
            </div>
          </div>

          {/* Estilos por posição */}
          {result.estilosPorPosicao.length > 0 && (
            <div className="bg-card border border-card-border rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <BookOpen className="w-4 h-4 text-primary" />
                <span className="font-semibold text-white text-sm">Estilos por Posição</span>
              </div>
              <div className="space-y-3">
                {result.estilosPorPosicao.map((ep, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <span className="text-xs font-mono font-bold text-primary bg-primary/10 border border-primary/30 rounded px-2 py-1 min-w-[44px] text-center flex-shrink-0">
                      {ep.posicao}
                    </span>
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-white">{ep.estilo}</span>
                      <p className="text-xs text-muted-foreground mt-0.5">{ep.motivo}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Dicas táticas */}
          {result.dicasTaticas.length > 0 && (
            <div className="bg-card border border-card-border rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <ChevronRight className="w-4 h-4 text-primary" />
                <span className="font-semibold text-white text-sm">Dicas Táticas</span>
              </div>
              <ol className="space-y-3">
                {result.dicasTaticas.map((dica, i) => (
                  <li key={i} className="flex items-start gap-3 text-sm text-muted-foreground">
                    <span className="flex-shrink-0 w-5 h-5 rounded-full bg-primary/20 border border-primary/40 text-primary text-xs font-bold flex items-center justify-center">
                      {i + 1}
                    </span>
                    {dica}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Fontes */}
          {result.fontes.length > 0 && (
            <div className="bg-card border border-card-border rounded-xl p-5">
              <div className="flex items-center gap-2 mb-3">
                <Youtube className="w-4 h-4 text-red-400" />
                <span className="font-semibold text-white text-sm">Referências Encontradas</span>
              </div>
              <div className="space-y-2">
                {result.fontes.map((f, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 flex-shrink-0">
                      {f.tipo}
                    </span>
                    {f.titulo}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Buscar novamente */}
          <button
            onClick={() => { setResult(null); setDescricao(""); }}
            className="w-full py-2.5 rounded-lg border border-card-border text-muted-foreground hover:text-white hover:border-primary/40 text-sm transition-colors"
          >
            Nova Pesquisa
          </button>
        </div>
      )}
    </div>
  );
}

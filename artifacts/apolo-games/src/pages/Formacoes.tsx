import React, { useState } from "react";
import { useGetFormations, getGetFormationsQueryKey } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Search, Lightbulb, Target, ChevronRight, Loader2, BookOpen, PlayCircle } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;

interface EstiloPosicao { posicao: string; estilo: string; motivo: string; }
interface VideoRec {
  platform: "youtube" | "tiktok";
  url: string;
  titulo: string;
  autor: string;
  motivo: string;
  thumb: string;
}
interface TacticalResult {
  formacaoRecomendada: string;
  motivoFormacao: string;
  estilosPorPosicao: EstiloPosicao[];
  dicasTaticas: string[];
  resumo: string;
  videos?: VideoRec[];
}

const EXEMPLOS = [
  "Contra-ataque com pontas rápidas",
  "Posse de bola desde a defesa",
  "Bola longa pro centroavante forte",
  "Pressão alta e jogo intenso",
  "Bloco baixo e sair no contra",
];

export default function Formacoes() {
  const { user } = useAuth();
  const { data: formations, isLoading } = useGetFormations({
    query: { queryKey: getGetFormationsQueryKey() }
  });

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
        body: JSON.stringify({ descricao: descricao.trim(), userName: firstName || undefined }),
      });
      const data = await resp.json() as TacticalResult & { error?: string };
      if (!resp.ok || data.error) { setError(data.error ?? "Erro ao buscar recomendações."); return; }
      setResult(data);
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto w-full space-y-10">

      {/* ── Consultor Tático APOLO ── */}
      <div className="space-y-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white mb-1">Formações Táticas</h1>
          <p className="text-muted-foreground text-sm">Descreva seu estilo de jogo e a APOLO recomenda a melhor tática — ou explore todas as formações abaixo.</p>
        </div>

        <div className="bg-card border border-card-border rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Search className="w-4 h-4 text-primary" />
            Como você joga?
          </div>

          <textarea
            value={descricao}
            onChange={e => setDescricao(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && e.ctrlKey) void handleConsultar(); }}
            placeholder="Ex: gosto de contra-ataque com pontas rápidas e um centroavante forte na área…"
            rows={2}
            className="w-full bg-background border border-card-border rounded-lg px-4 py-3 text-sm text-white placeholder-muted-foreground focus:outline-none focus:border-primary/50 resize-none transition-colors"
          />

          <div className="flex flex-wrap gap-2">
            {EXEMPLOS.map((ex, i) => (
              <button key={i} onClick={() => setDescricao(ex)}
                className="text-xs px-3 py-1.5 rounded-full border border-card-border text-muted-foreground hover:text-white hover:border-primary/40 transition-colors">
                {ex}
              </button>
            ))}
          </div>

          <button onClick={() => void handleConsultar()} disabled={!descricao.trim() || loading}
            className="w-full py-2.5 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-40 text-black font-semibold text-sm transition-colors flex items-center justify-center gap-2">
            {loading ? <><Loader2 className="w-4 h-4 animate-spin" />Pesquisando táticas…</> : <><Search className="w-4 h-4" />Buscar Recomendação</>}
          </button>

          {loading && (
            <p className="text-xs text-center text-muted-foreground animate-pulse">
              A APOLO está pesquisando informações táticas para o seu estilo…
            </p>
          )}
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-sm text-red-400">{error}</div>
        )}

        {result && (
          <div className="space-y-3 animate-in fade-in duration-300">
            {/* Resumo */}
            <div className="bg-primary/10 border border-primary/30 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-2 text-primary font-semibold text-sm">
                <Lightbulb className="w-4 h-4" />APOLO diz
              </div>
              <p className="text-white text-sm leading-relaxed">{result.resumo}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Formação */}
              <div className="bg-card border border-card-border rounded-xl p-5">
                <div className="flex items-center gap-2 mb-3">
                  <Target className="w-4 h-4 text-primary" />
                  <span className="font-semibold text-white text-sm">Formação Recomendada</span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-3xl font-bold font-mono text-primary tracking-widest">{result.formacaoRecomendada}</span>
                  <p className="text-xs text-muted-foreground flex-1">{result.motivoFormacao}</p>
                </div>
              </div>

              {/* Dicas */}
              {result.dicasTaticas.length > 0 && (
                <div className="bg-card border border-card-border rounded-xl p-5">
                  <div className="flex items-center gap-2 mb-3">
                    <ChevronRight className="w-4 h-4 text-primary" />
                    <span className="font-semibold text-white text-sm">Dicas Táticas</span>
                  </div>
                  <ol className="space-y-2">
                    {result.dicasTaticas.map((dica, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                        <span className="flex-shrink-0 w-4 h-4 rounded-full bg-primary/20 border border-primary/40 text-primary text-[10px] font-bold flex items-center justify-center">{i + 1}</span>
                        {dica}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>

            {/* Estilos por posição */}
            {result.estilosPorPosicao.length > 0 && (
              <div className="bg-card border border-card-border rounded-xl p-5">
                <div className="flex items-center gap-2 mb-3">
                  <BookOpen className="w-4 h-4 text-primary" />
                  <span className="font-semibold text-white text-sm">Estilos por Posição</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {result.estilosPorPosicao.map((ep, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <span className="text-xs font-mono font-bold text-primary bg-primary/10 border border-primary/30 rounded px-2 py-0.5 min-w-[40px] text-center flex-shrink-0">{ep.posicao}</span>
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-white">{ep.estilo}</span>
                        <p className="text-[10px] text-muted-foreground">{ep.motivo}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}


            {/* Vídeos recomendados */}
            {(result.videos?.length ?? 0) > 0 && (
              <div className="bg-card border border-card-border rounded-xl p-5">
                <div className="flex items-center gap-2 mb-3">
                  <PlayCircle className="w-4 h-4 text-primary" />
                  <span className="font-semibold text-white text-sm">Vídeos Recomendados</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {result.videos!.map((v, i) => (
                    <a key={i} href={v.url} target="_blank" rel="noopener noreferrer"
                      className="group border border-card-border rounded-lg overflow-hidden hover:border-primary/50 transition-colors bg-background">
                      <div className="relative aspect-video bg-card-border/20">
                        <img src={v.thumb.startsWith("/api/") ? api(v.thumb.slice(4)) : v.thumb} alt={v.titulo} loading="lazy"
                          className="w-full h-full object-cover"
                          onError={e => { (e.currentTarget.parentElement!.parentElement as HTMLElement).style.display = "none"; }} />
                        <span className={`absolute top-2 left-2 text-[10px] font-bold uppercase px-2 py-0.5 rounded ${v.platform === "youtube" ? "bg-red-600 text-white" : "bg-black text-white border border-white/30"}`}>
                          {v.platform === "youtube" ? "YouTube" : "TikTok"}
                        </span>
                        <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/40">
                          <PlayCircle className="w-10 h-10 text-white" />
                        </span>
                      </div>
                      <div className="p-3 space-y-1">
                        <p className="text-xs font-semibold text-white line-clamp-2">{v.titulo}</p>
                        {v.autor && <p className="text-[10px] text-muted-foreground">{v.autor}</p>}
                        {v.motivo && <p className="text-[10px] text-primary/90 leading-snug">{v.motivo}</p>}
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            )}

            <button onClick={() => { setResult(null); setDescricao(""); }}
              className="w-full py-2 rounded-lg border border-card-border text-muted-foreground hover:text-white hover:border-primary/40 text-sm transition-colors">
              Nova Pesquisa
            </button>
          </div>
        )}
      </div>

      {/* ── Divider ── */}
      <div className="flex items-center gap-3">
        <div className="flex-1 h-px bg-card-border" />
        <span className="text-xs text-muted-foreground uppercase tracking-widest">Todas as Formações</span>
        <div className="flex-1 h-px bg-card-border" />
      </div>

      {/* ── Formation cards ── */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-72 bg-card border border-card-border rounded-xl animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {formations?.map((form) => (
            <div key={form.id} className="bg-card border border-card-border rounded-xl overflow-hidden hover:border-primary/50 transition-colors flex flex-col">
              <div className="p-5 border-b border-card-border flex items-center justify-between bg-card-border/10">
                <h3 className="font-bold text-2xl text-white tracking-widest font-mono">{form.name}</h3>
                <Badge variant="outline" className="border-primary/30 text-primary uppercase text-[10px]">{form.style}</Badge>
              </div>
              <div className="p-5 flex-1 flex flex-col gap-6">
                <p className="text-sm text-muted-foreground line-clamp-2 min-h-[40px]">{form.description}</p>
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground font-medium uppercase tracking-wider">Ataque</span>
                      <span className="font-mono text-white">{form.attackRating || 0}/100</span>
                    </div>
                    <Progress value={form.attackRating || 0} className="h-2 bg-background [&>div]:bg-amber-500" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground font-medium uppercase tracking-wider">Meio-Campo</span>
                      <span className="font-mono text-white">{form.midRating || 0}/100</span>
                    </div>
                    <Progress value={form.midRating || 0} className="h-2 bg-background [&>div]:bg-blue-500" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground font-medium uppercase tracking-wider">Defesa</span>
                      <span className="font-mono text-white">{form.defenseRating || 0}/100</span>
                    </div>
                    <Progress value={form.defenseRating || 0} className="h-2 bg-background [&>div]:bg-primary" />
                  </div>
                </div>
                <div className="mt-auto pt-4 border-t border-card-border">
                  <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-2">Posições em campo</div>
                  <div className="flex flex-wrap gap-1">
                    {form.positions.map((pos, i) => (
                      <span key={i} className="text-xs font-mono font-bold text-white bg-background border border-card-border px-1.5 py-0.5 rounded">{pos}</span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

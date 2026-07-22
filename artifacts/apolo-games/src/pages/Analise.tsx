import React, { useState, useRef, useCallback } from "react";
import {
  useGetPlayers, useGetFormations, useAnalyzeTeam,
  getGetPlayersQueryKey, getGetFormationsQueryKey,
} from "@workspace/api-client-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { PlayerApoloCard } from "@/components/ApoloCard";
import { Badge } from "@/components/ui/badge";
import {
  Loader2, Plus, X, BrainCircuit, Camera, Volume2, VolumeX,
  Swords, Shield, Map, Star, AlertTriangle, ChevronRight,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDebounce } from "@/hooks/use-debounce";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Player } from "@workspace/api-client-react";
import { ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar } from "recharts";

const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;

// ── Types ─────────────────────────────────────────────────────────────────────
interface SetorAvaliacao { nota: number; comentario: string; }
interface Diagnostico { sintoma: string; causa: string; solucao: string; }

interface AiAnalysis {
  estiloAtaque:         string;
  estiloDefesa:         string;
  formacaoRecomendada:  string;
  pontosFortes:         string[];
  pontosAtencao:        string[];
  diagnosticos?:        Diagnostico[];
  setores?: {
    ataque:     SetorAvaliacao;
    meioCampo:  SetorAvaliacao;
    defesa:     SetorAvaliacao;
  };
  resumoTatico:         string;
}

interface AnalysisResult {
  overallRating:  number;
  attackRating:   number;
  midfieldRating: number;
  defenseRating:  number;
  chemistryScore: number;
  strengths:      string[];
  weaknesses:     string[];
  recommendations:string[];
  players:        Player[];
  aiAnalysis?:    AiAnalysis | null;
}

interface ExtractedPlayer { name: string; position: string; }

// ── Web Speech API TTS (pt-BR nativo do browser) ─────────────────────────────
//
// Usa window.speechSynthesis — nativo, sem API key, sem backend.
// Prefere vozes pt-BR quando disponíveis; fallback para qualquer voz pt-*.

function pickVoiceBestEffort(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  // Priority: Google pt-BR (Neural/Natural) > any pt-BR > any pt-* > null
  return (
    voices.find(v => v.lang === "pt-BR" && /google/i.test(v.name)) ??
    voices.find(v => v.lang === "pt-BR") ??
    voices.find(v => v.lang.startsWith("pt")) ??
    null
  );
}

function useTTS() {
  const [speaking, setSpeaking] = useState(false);
  const [noVoiceWarning, setNoVoiceWarning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;
  // We track remaining sentences so stop() can abort the chain.
  const remainingRef = useRef<string[]>([]);

  const stop = useCallback(() => {
    remainingRef.current = [];
    if (supported) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, [supported]);

  const speak = useCallback((text: string) => {
    if (!supported) { setError("Seu browser não suporta leitura em voz."); return; }
    stop();
    setError(null);
    setNoVoiceWarning(false);

    // Split into sentences to avoid browser cutting off long utterances.
    // Keep punctuation attached to the preceding sentence.
    const sentences = text.match(/[^.!?]+[.!?]*/g)?.map(s => s.trim()).filter(Boolean) ?? [text];

    const doSpeak = () => {
      const voice = pickVoiceBestEffort();
      if (!voice) {
        setNoVoiceWarning(true);
        // Continue anyway — the browser may still use a default voice
      }

      remainingRef.current = [...sentences];

      const speakNext = () => {
        const sentence = remainingRef.current.shift();
        if (!sentence) { setSpeaking(false); return; }

        const utt = new SpeechSynthesisUtterance(sentence);
        if (voice) utt.voice = voice;
        utt.lang  = "pt-BR";
        utt.rate  = 0.95;
        utt.pitch = 1.0;

        utt.onstart = () => setSpeaking(true);
        utt.onend   = speakNext;
        utt.onerror = (e) => {
          if (e.error !== "interrupted") {
            setError("Erro na leitura em voz.");
            setSpeaking(false);
          }
        };

        window.speechSynthesis.speak(utt);
      };

      speakNext();
    };

    if (window.speechSynthesis.getVoices().length > 0) {
      doSpeak();
    } else {
      window.speechSynthesis.addEventListener("voiceschanged", doSpeak, { once: true });
    }
  }, [supported, stop]);

  const active = speaking;
  const loading = false;
  return { speak, stop, speaking, loading, active, supported, error, noVoiceWarning };
}

// ── Player picker dialog ──────────────────────────────────────────────────────
function PlayerSelector({
  onSelect, excludeIds, initialSearch = "",
}: {
  onSelect: (p: Player) => void;
  excludeIds: number[];
  initialSearch?: string;
}) {
  const [search, setSearch] = useState(initialSearch);
  const debouncedSearch = useDebounce(search, 300);
  const { data } = useGetPlayers(
    { search: debouncedSearch || undefined, limit: 10 },
    { query: { queryKey: getGetPlayersQueryKey({ search: debouncedSearch || undefined, limit: 10 }) } },
  );

  return (
    <div className="space-y-4">
      <Input
        placeholder="Buscar jogador..."
        value={search}
        onChange={e => setSearch(e.target.value)}
        className="bg-background border-card-border"
        autoFocus
      />
      <ScrollArea className="h-[300px] w-full">
        <div className="space-y-2 pr-4">
          {data?.players?.filter(p => !excludeIds.includes(p.id)).map(player => (
            <button
              key={player.id}
              onClick={() => onSelect(player)}
              className="w-full flex items-center justify-between p-3 rounded-lg bg-card border border-card-border hover:border-primary/50 transition-colors text-left"
            >
              <div className="min-w-0">
                <p className="font-medium text-white truncate">{player.name}</p>
                <div className="flex gap-2 text-xs text-muted-foreground mt-0.5">
                  <Badge variant="outline" className="text-[10px] py-0">{player.position}</Badge>
                  <span className="truncate">{player.club}</span>
                </div>
              </div>
              <span className="font-mono font-bold text-primary text-lg ml-3 flex-shrink-0">{player.overall}</span>
            </button>
          ))}
          {(!data?.players || data.players.length === 0) && (
            <p className="text-center text-muted-foreground py-8 text-sm">Nenhum jogador encontrado.</p>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

// ── Screenshot upload modal ───────────────────────────────────────────────────
function ScreenshotUploadModal({
  open,
  onClose,
  onExtracted,
}: {
  open: boolean;
  onClose: () => void;
  onExtracted: (formation: string | null, players: ExtractedPlayer[]) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const [extracted, setExtracted] = useState<{ formation: string | null; players: ExtractedPlayer[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function processFile(file: File) {
    setLoading(true);
    setError(null);
    setExtracted(null);
    try {
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onload  = () => resolve((reader.result as string).split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const resp = await fetch(api("/teams/analyze-screenshot"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: base64, mimeType: file.type }),
      });

      if (!resp.ok) throw new Error(`Erro ${resp.status}`);
      const data = await resp.json() as { formation: string | null; extractedPlayers: ExtractedPlayer[] };
      setExtracted({ formation: data.formation, players: data.extractedPlayers });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao analisar imagem");
    } finally {
      setLoading(false);
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith("image/")) void processFile(file);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
  }

  function confirm() {
    if (!extracted) return;
    onExtracted(extracted.formation, extracted.players);
    onClose();
    setExtracted(null);
  }

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) { onClose(); setExtracted(null); setError(null); } }}>
      <DialogContent className="bg-card border-card-border text-foreground max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-primary" />
            Ler Print do Time
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground -mt-1">
          Envie uma captura de tela do seu time no eFootball. A IA detecta a formação e os jogadores automaticamente.
        </p>

        {!extracted && (
          <div
            className={`relative border-2 border-dashed rounded-xl p-8 text-center transition-colors cursor-pointer
              ${dragging ? "border-primary bg-primary/5" : "border-card-border hover:border-primary/40 hover:bg-card-border/20"}`}
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileRef.current?.click()}
          >
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
            {loading ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="w-10 h-10 animate-spin text-primary" />
                <p className="text-sm font-medium text-white">Analisando com IA…</p>
                <p className="text-xs text-muted-foreground">Gemini está lendo seu print</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
                  <Camera className="w-7 h-7 text-primary" />
                </div>
                <div>
                  <p className="font-semibold text-white">Arraste o print aqui</p>
                  <p className="text-sm text-muted-foreground mt-1">ou clique para selecionar</p>
                </div>
                <p className="text-xs text-muted-foreground">PNG, JPG, WEBP — qualquer tela do eFootball</p>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="bg-destructive/10 border border-destructive/30 rounded-lg p-3 text-sm text-red-400">
            {error}
          </div>
        )}

        {extracted && (
          <div className="space-y-4">
            <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                <p className="text-sm font-bold text-primary">IA detectou:</p>
              </div>
              {extracted.formation && (
                <div className="flex items-center gap-2">
                  <Badge className="bg-primary text-primary-foreground font-mono">{extracted.formation}</Badge>
                  <span className="text-xs text-muted-foreground">formação detectada</span>
                </div>
              )}
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {extracted.players.map((p, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <span className="text-[10px] font-bold text-primary/70 bg-primary/10 px-1.5 py-0.5 rounded w-12 text-center flex-shrink-0">
                      {p.position}
                    </span>
                    <span className="text-white">{p.name}</span>
                  </div>
                ))}
                {extracted.players.length === 0 && (
                  <p className="text-sm text-muted-foreground">Nenhum jogador detectado.</p>
                )}
              </div>
            </div>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => { setExtracted(null); setError(null); }}>
                Nova Imagem
              </Button>
              <Button className="flex-1 font-bold" onClick={confirm} disabled={extracted.players.length === 0 && !extracted.formation}>
                Usar Este Elenco
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Analysis section card ─────────────────────────────────────────────────────
function AnalysisSection({
  icon, title, accentColor, children,
}: {
  icon: React.ReactNode;
  title: string;
  accentColor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border p-4 space-y-2" style={{ borderColor: `${accentColor}30`, backgroundColor: `${accentColor}06` }}>
      <div className="flex items-center gap-2">
        <div className="w-5 h-5 flex-shrink-0" style={{ color: accentColor }}>{icon}</div>
        <h4 className="text-xs font-black uppercase tracking-widest" style={{ color: accentColor }}>{title}</h4>
      </div>
      <div className="text-sm text-gray-300 leading-relaxed pl-7">{children}</div>
    </div>
  );
}

// ── TTS button ────────────────────────────────────────────────────────────────
function TTSButton({ text, tts }: { text: string; tts: ReturnType<typeof useTTS> }) {
  return (
    <button
      onClick={() => tts.active ? tts.stop() : tts.speak(text)}
      disabled={tts.loading && !tts.speaking}
      className={`flex items-center gap-2 text-xs font-bold px-3 py-2 rounded-lg border transition-all disabled:opacity-60 ${
        tts.active
          ? "border-primary/50 bg-primary/10 text-primary"
          : "border-card-border text-muted-foreground hover:border-primary/40 hover:text-white"
      }`}
    >
      {tts.loading ? (
        <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Preparando…</>
      ) : tts.speaking ? (
        <><VolumeX className="w-3.5 h-3.5" /> Parar Leitura</>
      ) : (
        <><Volume2 className="w-3.5 h-3.5" /> Ouvir Análise</>
      )}
    </button>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function Analise() {
  const [selectedPlayers, setSelectedPlayers] = useState<Player[]>([]);
  const [formation, setFormation] = useState<string>("");
  const [pickerOpen, setPickerOpen]       = useState(false);
  const [pickerSearch, setPickerSearch]   = useState("");
  const [screenshotOpen, setScreenshotOpen] = useState(false);
  const [autoLoading, setAutoLoading]     = useState(false);
  const tts = useTTS();

  const { data: formations } = useGetFormations({
    query: { queryKey: getGetFormationsQueryKey() },
  });

  const analyzeTeam = useAnalyzeTeam();
  const analysis = analyzeTeam.data as AnalysisResult | undefined;
  const aiAnalysis = analysis?.aiAnalysis ?? null;

  // ── TTS text assembly ─────────────────────────────────────────────────────
  const ttsText = aiAnalysis
    ? [
        `Relatório APOLO para a formação ${formation || "selecionada"}.`,
        aiAnalysis.estiloAtaque,
        `Sobre a defesa: ${aiAnalysis.estiloDefesa}`,
        `Pontos fortes: ${aiAnalysis.pontosFortes.join(". ")}.`,
        `Pontos de atenção: ${aiAnalysis.pontosAtencao.join(". ")}.`,
        aiAnalysis.diagnosticos && aiAnalysis.diagnosticos.length > 0
          ? `Diagnósticos: ${aiAnalysis.diagnosticos.map(d => `${d.sintoma}. Causa: ${d.causa}. Solução: ${d.solucao}`).join(". ")}`
          : "",
        aiAnalysis.resumoTatico,
      ].filter(Boolean).join(" ")
    : analysis
    ? [
        `Relatório APOLO. Overall do time: ${analysis.overallRating}. Química: ${analysis.chemistryScore}.`,
        analysis.strengths.length > 0 ? `Pontos fortes: ${analysis.strengths.join(". ")}.` : "",
        analysis.weaknesses.length > 0 ? `Pontos de atenção: ${analysis.weaknesses.join(". ")}.` : "",
      ].filter(Boolean).join(" ")
    : "";

  // ── Radar chart data ──────────────────────────────────────────────────────
  const chartData = analysis ? [
    { subject: "Ataque",     A: analysis.attackRating,   fullMark: 100 },
    { subject: "Meio-campo", A: analysis.midfieldRating, fullMark: 100 },
    { subject: "Defesa",     A: analysis.defenseRating,  fullMark: 100 },
    { subject: "Química",    A: analysis.chemistryScore, fullMark: 100 },
    { subject: "Geral",      A: analysis.overallRating,  fullMark: 100 },
  ] : [];

  // ── Screenshot extraction handler ─────────────────────────────────────────
  async function handleExtracted(detectedFormation: string | null, extractedPlayers: ExtractedPlayer[]) {
    if (detectedFormation) setFormation(detectedFormation);

    if (extractedPlayers.length === 0) return;
    setAutoLoading(true);

    // Search for each player name and auto-add the best match
    const added: Player[] = [...selectedPlayers];
    for (const ep of extractedPlayers.slice(0, 11 - selectedPlayers.length)) {
      try {
        const resp = await fetch(api(`/players?search=${encodeURIComponent(ep.name)}&limit=1`));
        if (!resp.ok) continue;
        const data = await resp.json() as { players: Player[] };
        const match = data.players?.[0];
        if (match && !added.find(p => p.id === match.id)) {
          added.push(match);
        }
      } catch { /* skip */ }
    }
    setSelectedPlayers(added);
    setAutoLoading(false);
  }

  function handleAnalyze() {
    if (selectedPlayers.length === 0 || !formation) return;
    tts.stop();
    analyzeTeam.mutate({
      data: {
        playerIds: selectedPlayers.map(p => p.id),
        formation,
        managerId: null,
      },
    });
  }

  const hasAnalysis = !!analysis;

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto w-full space-y-6">
      {/* ── Page header ─────────────────────────────────────────────────── */}
      <div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white mb-1">Análise de Time</h1>
        <p className="text-muted-foreground text-sm md:text-base">
          Monte seu elenco e receba uma análise tática completa gerada pela IA.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* ── Left: squad builder ─────────────────────────────────────────── */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-card border border-card-border rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <h2 className="text-lg font-bold text-white">
                Seu Elenco
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  ({selectedPlayers.length}/11)
                </span>
              </h2>
              <div className="flex items-center gap-2">
                {/* Screenshot upload */}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setScreenshotOpen(true)}
                  className="border-primary/30 text-primary hover:bg-primary/5"
                >
                  <Camera className="w-4 h-4 mr-1.5" />
                  Ler Print
                </Button>
                {/* Manual add */}
                <Dialog open={pickerOpen} onOpenChange={v => { setPickerOpen(v); if (!v) setPickerSearch(""); }}>
                  <DialogTrigger asChild>
                    <Button size="sm" disabled={selectedPlayers.length >= 11}>
                      <Plus className="w-4 h-4 mr-1.5" /> Adicionar
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="bg-card border-card-border text-foreground">
                    <DialogHeader><DialogTitle>Selecione um jogador</DialogTitle></DialogHeader>
                    <PlayerSelector
                      excludeIds={selectedPlayers.map(p => p.id)}
                      initialSearch={pickerSearch}
                      onSelect={p => {
                        setSelectedPlayers(prev => [...prev, p]);
                        setPickerOpen(false);
                      }}
                    />
                  </DialogContent>
                </Dialog>
              </div>
            </div>

            {autoLoading ? (
              <div className="py-12 flex flex-col items-center gap-3 text-center">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground">Buscando jogadores detectados…</p>
              </div>
            ) : selectedPlayers.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {selectedPlayers.map(player => (
                  <div key={player.id} className="relative group">
                    <button
                      onClick={() => setSelectedPlayers(prev => prev.filter(p => p.id !== player.id))}
                      className="absolute -top-1.5 -right-1.5 z-10 bg-destructive text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity shadow-lg"
                      title="Remover"
                    >
                      <X className="w-3 h-3" />
                    </button>
                    <PlayerApoloCard player={player} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-16 text-center border border-dashed border-card-border rounded-xl bg-background/30">
                <Camera className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
                <p className="text-muted-foreground font-medium">Nenhum jogador ainda</p>
                <p className="text-xs text-muted-foreground/60 mt-1">
                  Adicione manualmente ou use "Ler Print" para importar do eFootball
                </p>
              </div>
            )}
          </div>
        </div>

        {/* ── Right: config + report ───────────────────────────────────────── */}
        <div className="lg:col-span-5 space-y-5">

          {/* Config card */}
          <div className="bg-card border border-card-border rounded-xl p-5">
            <h3 className="font-bold text-base text-white mb-4">Configuração Tática</h3>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 block">
                  Formação
                </label>
                <Select value={formation} onValueChange={setFormation}>
                  <SelectTrigger className="bg-background border-card-border">
                    <SelectValue placeholder="Selecione a formação..." />
                  </SelectTrigger>
                  <SelectContent>
                    {formations?.map(f => (
                      <SelectItem key={f.id} value={f.name}>{f.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                className="w-full font-bold"
                size="lg"
                onClick={handleAnalyze}
                disabled={selectedPlayers.length === 0 || !formation || analyzeTeam.isPending}
              >
                {analyzeTeam.isPending ? (
                  <><Loader2 className="w-5 h-5 animate-spin mr-2" /> Analisando…</>
                ) : (
                  <><BrainCircuit className="w-5 h-5 mr-2" /> Analisar com IA</>
                )}
              </Button>
              {analyzeTeam.isPending && (
                <p className="text-xs text-center text-muted-foreground animate-pulse">
                  Gemini está gerando sua análise tática…
                </p>
              )}
              {analyzeTeam.isError && (
                <div className="bg-red-950/40 border border-red-500/30 rounded-lg px-4 py-3 text-sm">
                  <p className="font-semibold text-red-400 mb-1">Erro ao analisar</p>
                  <p className="text-red-300/80 font-mono text-xs break-all">
                    {analyzeTeam.error instanceof Error
                      ? analyzeTeam.error.message
                      : "Erro desconhecido"}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* ── Relatório APOLO ─────────────────────────────────────────── */}
          {hasAnalysis && analysis && (
            <div className="bg-card border border-primary/30 rounded-xl overflow-hidden shadow-[0_0_24px_rgba(34,197,94,0.12)]">

              {/* Report header */}
              <div className="bg-primary/8 border-b border-primary/20 px-5 py-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BrainCircuit className="w-4 h-4 text-primary" />
                    <h3 className="font-black text-sm uppercase tracking-widest text-primary">Relatório APOLO</h3>
                  </div>
                  <TTSButton text={ttsText} tts={tts} />
                </div>
                {tts.error && (
                  <p className="mt-2 text-[11px] text-red-400/80 font-mono">
                    Voz: {tts.error}
                  </p>
                )}
                {tts.noVoiceWarning && !tts.error && (
                  <p className="mt-2 text-[11px] text-yellow-400/80">
                    ⚠ Nenhuma voz em português encontrada no seu dispositivo. A leitura pode usar inglês.
                  </p>
                )}
              </div>

              <div className="p-5 space-y-5">
                {/* Radar chart */}
                <div className="h-[180px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart cx="50%" cy="50%" outerRadius="75%" data={chartData}>
                      <PolarGrid stroke="rgba(255,255,255,0.06)" />
                      <PolarAngleAxis
                        dataKey="subject"
                        tick={{ fill: "#6b7280", fontSize: 10, fontWeight: 600 }}
                      />
                      <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                      <Radar name="Time" dataKey="A" stroke="#22c55e" fill="#22c55e" fillOpacity={0.25} strokeWidth={2} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>

                {/* Score pills */}
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: "Geral",      value: analysis.overallRating,  color: "#22c55e" },
                    { label: "Química",    value: analysis.chemistryScore, color: "#f59e0b" },
                    { label: "Ataque",     value: analysis.attackRating,   color: "#ef4444" },
                  ].map(({ label, value, color }) => (
                    <div key={label} className="bg-background rounded-lg p-2.5 border border-card-border text-center">
                      <p className="text-[9px] text-muted-foreground uppercase tracking-widest mb-0.5">{label}</p>
                      <p className="text-2xl font-black font-mono" style={{ color }}>{value}</p>
                    </div>
                  ))}
                </div>

                {/* ── AI Sections ─────────────────────────────────────── */}
                {aiAnalysis ? (
                  <div className="space-y-3">

                    {/* Visual field — sector ratings */}
                    {aiAnalysis.setores && (
                      <div className="rounded-xl overflow-hidden border border-card-border bg-background">
                        <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest text-center pt-2 pb-1">Campo Tático</p>
                        {/* Simplified pitch: 3 rows = ataque / meioCampo / defesa */}
                        {(["ataque", "meioCampo", "defesa"] as const).map((setor) => {
                          const cfg = {
                            ataque:    { label: "Ataque",     color: "#ef4444", icon: "⚔" },
                            meioCampo: { label: "Meio-Campo", color: "#f59e0b", icon: "◆" },
                            defesa:    { label: "Defesa",     color: "#3b82f6", icon: "🛡" },
                          }[setor];
                          const s = aiAnalysis.setores![setor];
                          const nota = Math.max(1, Math.min(10, s.nota));
                          const pct = nota * 10;
                          const barColor = nota >= 7 ? "#22c55e" : nota >= 5 ? "#f59e0b" : "#ef4444";
                          return (
                            <div key={setor}
                              className="border-b border-card-border last:border-b-0 px-3 py-2.5 hover:bg-white/[0.02] transition-colors">
                              <div className="flex items-center gap-3">
                                <span className="text-sm flex-shrink-0 w-5 text-center">{cfg.icon}</span>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: cfg.color }}>
                                      {cfg.label}
                                    </span>
                                    <span className="text-sm font-black font-mono" style={{ color: barColor }}>
                                      {nota}/10
                                    </span>
                                  </div>
                                  {/* Bar */}
                                  <div className="h-1 rounded-full bg-white/5 overflow-hidden">
                                    <div className="h-full rounded-full transition-all duration-700"
                                      style={{ width: `${pct}%`, backgroundColor: barColor }} />
                                  </div>
                                  {s.comentario && (
                                    <p className="text-[10px] text-muted-foreground mt-1 leading-relaxed">{s.comentario}</p>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Coach summary — full paragraph */}
                    {aiAnalysis.resumoTatico && (
                      <div className="bg-primary/5 border border-primary/20 rounded-xl px-4 py-3.5">
                        <p className="text-[10px] font-bold text-primary uppercase tracking-widest mb-2 flex items-center gap-1.5">
                          <BrainCircuit className="w-3 h-3" /> Análise do Treinador
                        </p>
                        <p className="text-sm text-foreground/90 leading-relaxed">{aiAnalysis.resumoTatico}</p>
                      </div>
                    )}

                    <AnalysisSection
                      icon={<Swords className="w-full h-full" />}
                      title="Estilo de Ataque"
                      accentColor="#ef4444"
                    >
                      {aiAnalysis.estiloAtaque}
                    </AnalysisSection>

                    <AnalysisSection
                      icon={<Shield className="w-full h-full" />}
                      title="Estilo de Defesa"
                      accentColor="#3b82f6"
                    >
                      {aiAnalysis.estiloDefesa}
                    </AnalysisSection>

                    <AnalysisSection
                      icon={<Map className="w-full h-full" />}
                      title="Formação Recomendada"
                      accentColor="#a855f7"
                    >
                      {aiAnalysis.formacaoRecomendada}
                    </AnalysisSection>

                    <AnalysisSection
                      icon={<Star className="w-full h-full" />}
                      title="Pontos Fortes"
                      accentColor="#22c55e"
                    >
                      <ul className="space-y-1.5">
                        {aiAnalysis.pontosFortes.map((item, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <ChevronRight className="w-3.5 h-3.5 text-green-500 flex-shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </AnalysisSection>

                    <AnalysisSection
                      icon={<AlertTriangle className="w-full h-full" />}
                      title="Pontos de Atenção"
                      accentColor="#f59e0b"
                    >
                      <ul className="space-y-1.5">
                        {aiAnalysis.pontosAtencao.map((item, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <ChevronRight className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </AnalysisSection>

                    {/* Diagnostics — cause → effect → solution */}
                    {aiAnalysis.diagnosticos && aiAnalysis.diagnosticos.length > 0 && (
                      <AnalysisSection
                        icon={<AlertTriangle className="w-full h-full" />}
                        title="Diagnósticos Táticos"
                        accentColor="#f97316"
                      >
                        <div className="space-y-3">
                          {aiAnalysis.diagnosticos.map((d, i) => (
                            <div key={i} className="border border-card-border rounded-lg overflow-hidden">
                              <div className="bg-orange-500/8 border-b border-card-border px-3 py-1.5">
                                <p className="text-[10px] font-bold text-orange-400 uppercase tracking-wider">
                                  Sintoma {i + 1}
                                </p>
                                <p className="text-sm font-medium text-foreground">{d.sintoma}</p>
                              </div>
                              <div className="px-3 py-2 space-y-1.5">
                                <p className="text-xs">
                                  <span className="text-muted-foreground font-semibold">Causa: </span>
                                  <span className="text-foreground/80">{d.causa}</span>
                                </p>
                                <p className="text-xs">
                                  <span className="text-green-400 font-semibold">✓ Solução: </span>
                                  <span className="text-foreground/80">{d.solucao}</span>
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </AnalysisSection>
                    )}
                  </div>
                ) : (
                  /* Fallback: heuristic only (Gemini unavailable) */
                  <div className="space-y-3 pt-2 border-t border-card-border">
                    <div className="flex items-center gap-2 px-3 py-2 bg-amber-500/8 border border-amber-500/20 rounded-lg">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                      <p className="text-[11px] text-amber-400/80">
                        Análise de IA indisponível — exibindo dados calculados
                      </p>
                    </div>
                    {analysis.strengths.length > 0 && (
                      <AnalysisSection icon={<Star className="w-full h-full" />} title="Pontos Fortes" accentColor="#22c55e">
                        <ul className="space-y-1">
                          {analysis.strengths.map((s, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <ChevronRight className="w-3 h-3 text-green-500 flex-shrink-0 mt-0.5" />
                              <span>{s}</span>
                            </li>
                          ))}
                        </ul>
                      </AnalysisSection>
                    )}
                    {analysis.weaknesses.length > 0 && (
                      <AnalysisSection icon={<AlertTriangle className="w-full h-full" />} title="Pontos de Atenção" accentColor="#f59e0b">
                        <ul className="space-y-1">
                          {analysis.weaknesses.map((w, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <ChevronRight className="w-3 h-3 text-amber-500 flex-shrink-0 mt-0.5" />
                              <span>{w}</span>
                            </li>
                          ))}
                        </ul>
                      </AnalysisSection>
                    )}
                    {analysis.recommendations.length > 0 && (
                      <AnalysisSection icon={<Map className="w-full h-full" />} title="Recomendações" accentColor="#a855f7">
                        <ul className="space-y-1">
                          {analysis.recommendations.map((r, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <ChevronRight className="w-3 h-3 text-purple-400 flex-shrink-0 mt-0.5" />
                              <span>{r}</span>
                            </li>
                          ))}
                        </ul>
                      </AnalysisSection>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Screenshot modal */}
      <ScreenshotUploadModal
        open={screenshotOpen}
        onClose={() => setScreenshotOpen(false)}
        onExtracted={handleExtracted}
      />
    </div>
  );
}

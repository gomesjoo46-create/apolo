import React, { useState, useRef, useCallback, useEffect } from "react";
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
  MessageCircle, Send, Mic, MicOff,
} from "lucide-react";
import { useVoiceInput } from "@/hooks/use-voice-input";
import { useAuth } from "@/context/AuthContext";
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
  narrativaFortes:      string;       // prose (new)
  narrativaAtencao:     string;       // prose (new)
  // legacy compat — may come from old endpoint
  pontosFortes?:        string[];
  pontosAtencao?:       string[];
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
  formation?:     string | null;    // only present on image-based analysis
  // Nomes lidos da imagem mas não encontrados no banco (nome pode estar errado)
  unconfirmedNames?: { name: string; position: string }[];
}

interface ExtractedPlayer { name: string; position: string; }

// Monta o contexto de jogadores para o chat, separando titulares e reservas
// (o campo squad vem do backend quando prints dos bancos foram enviados).
function buildSquadContext(players: Player[]): string {
  type P = Player & { squad?: string; playingStyle?: string | null };
  const fmt = (p: P) =>
    `  - ${p.name} (${p.position}): OVR ${p.overall ?? "?"}${p.playingStyle ? ` [${p.playingStyle}]` : " [estilo: NÃO CONFIRMADO]"}`;
  const withSquad = players as P[];
  const starters = withSquad.filter(p => p.squad !== "reserva");
  const reserves = withSquad.filter(p => p.squad === "reserva");
  const parts: string[] = [];
  if (starters.length > 0) parts.push(`TIME TITULAR:\n${starters.map(fmt).join("\n")}`);
  if (reserves.length > 0) parts.push(`RESERVAS (bancos do usuário — disponíveis para troca):\n${reserves.map(fmt).join("\n")}`);
  return parts.join("\n");
}

// ── Google Cloud TTS — Neural2 pt-BR via backend ─────────────────────────────
//
// Chama POST /api/tts → retorna base64 MP3 → decodifica via Web Audio API.
// Web Audio API funciona no iOS Safari mesmo após operações async, ao contrário
// de HTMLAudioElement.play() que o iOS bloqueia quando não é chamado diretamente
// de um gesto do usuário (sem await no meio).

// Singleton AudioContext — criado uma vez, reutilizado em toda a sessão.
let _sharedAudioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext {
  if (!_sharedAudioCtx) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const AC = window.AudioContext ?? (window as any).webkitAudioContext;
    _sharedAudioCtx = new AC();
  }
  return _sharedAudioCtx;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function useTTS() {
  const [loading, setLoading]   = useState(false);
  const [playing, setPlaying]   = useState(false);
  const [error, setError]       = useState<string | null>(null);
  const [speed, setSpeedState]  = useState<1 | 1.5 | 2>(1);
  const sourceRef               = useRef<AudioBufferSourceNode | null>(null);
  const speedRef                = useRef<1 | 1.5 | 2>(1);

  const stop = useCallback(() => {
    if (sourceRef.current) {
      try { sourceRef.current.stop(); } catch { /* já parou */ }
      sourceRef.current = null;
    }
    setLoading(false);
    setPlaying(false);
  }, []);

  const setSpeed = useCallback((s: 1 | 1.5 | 2) => {
    speedRef.current = s;
    setSpeedState(s);
    // AudioBufferSourceNode.playbackRate é um AudioParam — atualiza em tempo real
    if (sourceRef.current) sourceRef.current.playbackRate.value = s;
  }, []);

  const speak = useCallback(async (text: string) => {
    stop();
    setError(null);
    setLoading(true);

    // ⚑ iOS Safari: resume() DEVE ser chamado aqui (ainda no contexto do gesto)
    // antes de qualquer await. Isso desbloqueia o AudioContext para a sessão inteira.
    const ctx = getAudioCtx();
    if (ctx.state === "suspended") {
      try { await ctx.resume(); } catch { /* ignora */ }
    }

    try {
      const resp = await fetch(api("/tts"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.slice(0, 4800) }),
      });

      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({})) as { error?: string };
        throw new Error(errBody.error ?? `Erro ${resp.status}`);
      }

      const { audioContent } = await resp.json() as { audioContent: string };

      const arrayBuffer = base64ToArrayBuffer(audioContent);
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = speedRef.current;
      source.connect(ctx.destination);
      source.onended = () => { setPlaying(false); sourceRef.current = null; };
      sourceRef.current = source;
      source.start(0);
      setLoading(false);
      setPlaying(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao gerar áudio.");
      setLoading(false);
    }
  }, [stop]);

  const speaking = playing;
  const active   = loading || playing;
  return { speak, stop, speaking, loading, active, supported: true, error, noVoiceWarning: false, speed, setSpeed };
}

// ── Tactical Pitch SVG — zona de atuação APOLO ───────────────────────────────
//  Orientação: ataque no topo, defesa na base (como o jogo mostra)
//  Cada terço recebe uma cor por nota (1-10): verde ≥7, amarelo ≥5, vermelho <5
function TacticalPitch({
  ataque, meioCampo, defesa,
}: {
  ataque:    { nota: number; comentario: string };
  meioCampo: { nota: number; comentario: string };
  defesa:    { nota: number; comentario: string };
}) {
  const zoneColor = (nota: number, alpha: number) => {
    const n = Math.max(1, Math.min(10, nota));
    if (n >= 7) return `rgba(34,197,94,${alpha})`;
    if (n >= 5) return `rgba(245,158,11,${alpha})`;
    return `rgba(239,68,68,${alpha})`;
  };
  const textColor = (nota: number) => {
    if (nota >= 7) return "#4ade80";
    if (nota >= 5) return "#fbbf24";
    return "#f87171";
  };
  const label = (nota: number) => {
    if (nota >= 9) return "DOMINANTE";
    if (nota >= 7) return "FORTE";
    if (nota >= 5) return "MÉDIO";
    if (nota >= 3) return "FRACO";
    return "CRÍTICO";
  };

  // SVG viewport
  const W = 280; const H = 390;
  // Pitch rect (inset for padding)
  const px = 20; const py = 18;
  const pw = W - px * 2; const ph = H - py * 2;
  // Zone heights (thirds)
  const zh = ph / 3;
  // Penalty area width/height
  const paW = pw * 0.54; const paH = zh * 0.52;
  const paX = px + (pw - paW) / 2;
  // Goal area
  const gaW = pw * 0.28; const gaH = zh * 0.22;
  const gaX = px + (pw - gaW) / 2;
  // Center circle radius
  const cr = ph * 0.08;

  const zones = [
    { key: "ataque",    setor: ataque,    y: py },
    { key: "meioCampo", setor: meioCampo, y: py + zh },
    { key: "defesa",    setor: defesa,    y: py + zh * 2 },
  ] as const;

  return (
    <div className="rounded-2xl overflow-hidden border border-white/10 bg-[#0a1a10] shadow-lg">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-3 pb-1">
        <p className="text-[9px] font-black text-white/40 uppercase tracking-[0.2em]">
          Campo Tático · APOLO
        </p>
        <p className="text-[9px] text-white/30 font-mono">ZONA DE ATUAÇÃO</p>
      </div>

      {/* SVG pitch */}
      <div className="flex justify-center pb-1">
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: 280, display: "block" }}>
          <defs>
            {/* Subtle grass texture gradient */}
            <linearGradient id="grassBg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0d2016" />
              <stop offset="50%" stopColor="#0a1a10" />
              <stop offset="100%" stopColor="#0d2016" />
            </linearGradient>
            {/* Zone fill gradients */}
            {zones.map(({ key, setor }) => (
              <linearGradient key={key} id={`zone-${key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={zoneColor(setor.nota, 0.38)} />
                <stop offset="100%" stopColor={zoneColor(setor.nota, 0.10)} />
              </linearGradient>
            ))}
            <radialGradient id="spotGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.12)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </radialGradient>
          </defs>

          {/* Pitch background */}
          <rect x={px} y={py} width={pw} height={ph} fill="url(#grassBg)" rx={6} />

          {/* ── Zone fills ─────────────────────────────────── */}
          {zones.map(({ key, setor, y }) => (
            <rect key={key} x={px} y={y} width={pw} height={zh}
              fill={`url(#zone-${key})`} opacity={0.9}
              rx={key === "ataque" ? "6 6 0 0" : key === "defesa" ? "0 0 6 6" : "0"}
            />
          ))}

          {/* ── Pitch markings ─────────────────────────────── */}
          {/* Outer boundary */}
          <rect x={px} y={py} width={pw} height={ph}
            fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth={1.5} rx={6} />

          {/* Halfway line */}
          <line x1={px} y1={py + zh} x2={px + pw} y2={py + zh}
            stroke="rgba(255,255,255,0.22)" strokeWidth={1.2} />
          <line x1={px} y1={py + zh * 2} x2={px + pw} y2={py + zh * 2}
            stroke="rgba(255,255,255,0.22)" strokeWidth={1.2} />

          {/* Center circle */}
          <circle cx={W / 2} cy={py + zh * 1.5} r={cr}
            fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth={1.2} />
          {/* Center spot */}
          <circle cx={W / 2} cy={py + zh * 1.5} r={2.5}
            fill="rgba(255,255,255,0.3)" />
          {/* Kick-off spot glow */}
          <circle cx={W / 2} cy={py + zh * 1.5} r={cr * 1.4}
            fill="url(#spotGlow)" />

          {/* Top penalty area */}
          <rect x={paX} y={py} width={paW} height={paH}
            fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth={1.2} />
          {/* Top goal area */}
          <rect x={gaX} y={py} width={gaW} height={gaH}
            fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={1} />
          {/* Top penalty spot */}
          <circle cx={W / 2} cy={py + paH * 0.62} r={2}
            fill="rgba(255,255,255,0.25)" />
          {/* Top penalty arc */}
          <path d={`M ${W / 2 - cr * 0.85} ${py + paH} A ${cr} ${cr} 0 0 1 ${W / 2 + cr * 0.85} ${py + paH}`}
            fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={1} />

          {/* Bottom penalty area */}
          <rect x={paX} y={py + ph - paH} width={paW} height={paH}
            fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth={1.2} />
          {/* Bottom goal area */}
          <rect x={gaX} y={py + ph - gaH} width={gaW} height={gaH}
            fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={1} />
          {/* Bottom penalty spot */}
          <circle cx={W / 2} cy={py + ph - paH * 0.62} r={2}
            fill="rgba(255,255,255,0.25)" />
          {/* Bottom penalty arc */}
          <path d={`M ${W / 2 - cr * 0.85} ${py + ph - paH} A ${cr} ${cr} 0 0 0 ${W / 2 + cr * 0.85} ${py + ph - paH}`}
            fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={1} />

          {/* Top goal */}
          <rect x={W / 2 - pw * 0.12} y={py - 8} width={pw * 0.24} height={9}
            fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.22)" strokeWidth={1.2} rx={1} />
          {/* Bottom goal */}
          <rect x={W / 2 - pw * 0.12} y={py + ph - 1} width={pw * 0.24} height={9}
            fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.22)" strokeWidth={1.2} rx={1} />

          {/* Corner arcs */}
          {[
            [px, py,    "0 0 1 0 4"], [px + pw, py,    "0 0 1 1 4"],
            [px, py + ph, "0 0 0 0 4"], [px + pw, py + ph, "0 0 0 1 4"],
          ].map(([cx, cy, arcD], i) => {
            const [,, sw, large, r] = (arcD as string).split(" ").map(Number);
            const cornerArcs = [
              `M ${px + 6} ${py} A 6 6 0 0 0 ${px} ${py + 6}`,
              `M ${px + pw - 6} ${py} A 6 6 0 0 1 ${px + pw} ${py + 6}`,
              `M ${px} ${py + ph - 6} A 6 6 0 0 0 ${px + 6} ${py + ph}`,
              `M ${px + pw - 6} ${py + ph} A 6 6 0 0 1 ${px + pw} ${py + ph - 6}`,
            ];
            return <path key={i} d={cornerArcs[i]} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth={1} />;
          })}

          {/* ── Zone labels ────────────────────────────────── */}
          {zones.map(({ key, setor, y }) => {
            const nota = Math.max(1, Math.min(10, setor.nota));
            const midY = y + zh / 2;
            const zoneName = key === "ataque" ? "ATAQUE" : key === "meioCampo" ? "MEIO" : "DEFESA";
            const lbl = label(nota);
            return (
              <g key={key}>
                {/* Zone name — left */}
                <text x={px + 8} y={midY - 9} fill="rgba(255,255,255,0.45)"
                  fontSize={8} fontWeight={700} letterSpacing={1.5}
                  fontFamily="system-ui, sans-serif">{zoneName}</text>
                {/* Strength label */}
                <text x={px + 8} y={midY + 3} fill={textColor(nota)}
                  fontSize={10} fontWeight={800} letterSpacing={0.5}
                  fontFamily="system-ui, sans-serif">{lbl}</text>
                {/* Score — right */}
                <text x={px + pw - 8} y={midY + 4} textAnchor="end"
                  fill={textColor(nota)} fontSize={20} fontWeight={900}
                  fontFamily="system-ui, monospace">{nota}</text>
                <text x={px + pw - 8} y={midY + 13} textAnchor="end"
                  fill="rgba(255,255,255,0.28)" fontSize={7} fontWeight={600}
                  fontFamily="system-ui, sans-serif">/10</text>
                {/* Thin separator glow */}
                {key !== "defesa" && (
                  <line x1={px + 2} y1={y + zh} x2={px + pw - 2} y2={y + zh}
                    stroke={zoneColor(setor.nota, 0.5)} strokeWidth={0.8} />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Sector comentários */}
      <div className="px-4 pb-4 space-y-2">
        {zones.map(({ key, setor }) => {
          const nota = Math.max(1, Math.min(10, setor.nota));
          const name = key === "ataque" ? "Ataque" : key === "meioCampo" ? "Meio-Campo" : "Defesa";
          return setor.comentario ? (
            <div key={key} className="flex items-start gap-2.5">
              <div className="w-1.5 h-1.5 rounded-full flex-shrink-0 mt-1.5"
                style={{ backgroundColor: zoneColor(nota, 1) }} />
              <p className="text-[10px] text-white/55 leading-relaxed">
                <span className="text-white/75 font-semibold">{name}: </span>
                {setor.comentario}
              </p>
            </div>
          ) : null;
        })}
      </div>
    </div>
  );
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
// ── Screenshot upload modal — sends image directly to Gemini for full analysis ─
// No DB player lookup. Gemini reads everything from the image itself.
type UploadSlotKey = "titular" | "banco2" | "banco3";
interface SlotImage { base64: string; mime: string; previewUrl: string }

function ScreenshotUploadModal({
  open,
  onClose,
  onAnalyzed,
}: {
  open: boolean;
  onClose: () => void;
  onAnalyzed: (
    result: AnalysisResult,
    previewUrl: string | null,
    imageBase64: string | null,
    imageMimeType: string | null,
    benchImages: { imageBase64: string; mimeType: string }[],
  ) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const [ready, setReady]     = useState<AnalysisResult | null>(null);
  const [slots, setSlots]     = useState<Partial<Record<UploadSlotKey, SlotImage>>>({});
  const [activeSlot, setActiveSlot] = useState<UploadSlotKey>("titular");
  const fileRef = useRef<HTMLInputElement>(null);

  const SLOT_META: { key: UploadSlotKey; label: string; required: boolean }[] = [
    { key: "titular", label: "Time Titular",  required: true  },
    { key: "banco2",  label: "2º Elenco",     required: false },
    { key: "banco3",  label: "3º Elenco",     required: false },
  ];

  function fullReset() {
    setReady(null);
    setError(null);
    setSlots(prev => {
      // Revoga todas as preview URLs ao fechar sem confirmar
      Object.values(prev).forEach(s => { if (s) URL.revokeObjectURL(s.previewUrl); });
      return {};
    });
    setActiveSlot("titular");
  }

  // Redimensiona/comprime a imagem no aparelho antes de enviar.
  // Motivos: prints de celular têm 5–15 MB; enviar em resolução total como
  // base64 estoura a memória em aparelhos fracos, pode passar do limite do
  // servidor (413) e demora demais em conexão lenta. Também converte HEIC
  // (iPhone) para JPEG, que a IA aceita.
  async function fileToSlot(file: File): Promise<SlotImage> {
    if (file.size > 30 * 1024 * 1024) {
      throw new Error("Imagem muito grande (mais de 30 MB). Tire um print normal da tela do jogo.");
    }
    const MAX_DIM = 1600;
    const objUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload  = () => resolve(i);
        i.onerror = () => reject(new Error("decode"));
        i.src = objUrl;
      });
      const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("decode");
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      const base64 = dataUrl.split(",")[1];
      if (!base64) throw new Error("decode");
      // Usa o data URL comprimido como preview — pequeno e sem risco de vazar object URLs
      return { base64, mime: "image/jpeg", previewUrl: dataUrl };
    } catch {
      // Navegador não conseguiu decodificar (ex.: HEIC no Android).
      // Fallback: envia o arquivo original SÓ se for formato aceito e pequeno.
      const okTypes = ["image/jpeg", "image/png", "image/webp"];
      if (okTypes.includes(file.type) && file.size <= 4 * 1024 * 1024) {
        const reader = new FileReader();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          reader.onload  = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error("read"));
          reader.readAsDataURL(file);
        });
        return { base64: dataUrl.split(",")[1], mime: file.type, previewUrl: dataUrl };
      }
      throw new Error("Seu aparelho não conseguiu processar essa imagem. Tente um print em JPG ou PNG (evite HEIC).");
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  const [reading, setReading] = useState(false);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setReading(true);
    setError(null);
    try {
      const img = await fileToSlot(file);
      setSlots(prev => ({ ...prev, [activeSlot]: img }));
      setReady(null);
    } catch (err) {
      setError(err instanceof Error && err.message !== "read"
        ? err.message
        : "Não foi possível ler a imagem. Tente outro arquivo.");
    } finally {
      setReading(false);
    }
  }

  function pickSlot(key: UploadSlotKey) {
    setActiveSlot(key);
    fileRef.current?.click();
  }

  function removeSlot(key: UploadSlotKey) {
    setSlots(prev => {
      const old = prev[key];
      if (old) URL.revokeObjectURL(old.previewUrl);
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setReady(null);
  }

  async function analyze() {
    const titular = slots.titular;
    if (!titular) return;
    setLoading(true);
    setReady(null);
    setError(null);
    try {
      const benchImages = [slots.banco2, slots.banco3]
        .filter((s): s is SlotImage => !!s)
        .map(s => ({ imageBase64: s.base64, mimeType: s.mime }));

      // Timeout explícito: em conexão lenta a requisição não pode ficar
      // pendurada para sempre sem mensagem na tela.
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 120_000);

      let resp: Response;
      try {
        resp = await fetch(api("/teams/analyze-from-image"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            imageBase64: titular.base64,
            mimeType: titular.mime,
            ...(benchImages.length > 0 ? { benchImages } : {}),
          }),
        });
      } finally {
        window.clearTimeout(timeoutId);
      }

      if (!resp.ok) {
        if (resp.status === 413) {
          throw new Error("As imagens ficaram grandes demais para enviar. Remova um print e tente novamente.");
        }
        const errBody = await resp.json().catch(() => ({})) as { error?: string };
        throw new Error(errBody.error ?? `Erro ${resp.status} — tente novamente`);
      }

      const result = await resp.json() as AnalysisResult;
      setReady(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("A análise demorou demais — sua conexão pode estar lenta. Verifique a internet e tente de novo.");
      } else if (err instanceof TypeError) {
        setError("Falha de conexão ao enviar as imagens. Verifique sua internet e tente novamente.");
      } else {
        setError(err instanceof Error ? err.message : "Falha ao analisar imagem. Tente novamente.");
      }
    } finally {
      setLoading(false);
    }
  }

  function confirm() {
    if (!ready || !slots.titular) return;
    const benchImages = [slots.banco2, slots.banco3]
      .filter((s): s is SlotImage => !!s)
      .map(s => ({ imageBase64: s.base64, mimeType: s.mime }));
    onAnalyzed(ready, slots.titular.previewUrl, slots.titular.base64, slots.titular.mime, benchImages);
    onClose();
    // Não revoga previewUrl do titular — o pai ainda exibe. Revoga só as dos bancos.
    setReady(null);
    setError(null);
    setSlots(prev => {
      if (prev.banco2) URL.revokeObjectURL(prev.banco2.previewUrl);
      if (prev.banco3) URL.revokeObjectURL(prev.banco3.previewUrl);
      return {};
    });
    setActiveSlot("titular");
  }

  const canAnalyze = !!slots.titular && !loading;
  const benchCount = (slots.banco2 ? 1 : 0) + (slots.banco3 ? 1 : 0);

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) { onClose(); fullReset(); } }}>
      <DialogContent className="bg-card border-card-border text-foreground max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-primary" />
            Análise por Print
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground -mt-1">
          Envie o print do <span className="text-white font-semibold">time titular</span> e, se quiser trocas
          concretas com jogadores que você já tem, envie também o <span className="text-white font-semibold">2º e 3º elenco</span> (reservas).
        </p>

        {/* ── Upload slots ── */}
        <div className="space-y-2">
          {SLOT_META.map(({ key, label, required }) => {
            const img = slots[key];
            return (
              <div key={key} className={`flex items-center gap-3 rounded-xl border p-2.5 transition-colors
                ${img ? "border-primary/40 bg-primary/5" : "border-card-border bg-black/20"}`}>
                {img ? (
                  <img src={img.previewUrl} alt={label} className="w-16 h-12 object-cover rounded-lg border border-card-border" />
                ) : (
                  <div className="w-16 h-12 rounded-lg bg-card-border/30 flex items-center justify-center">
                    <Camera className="w-5 h-5 text-muted-foreground" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white">
                    {label}
                    {required
                      ? <span className="ml-1.5 text-[10px] font-bold uppercase text-primary">obrigatório</span>
                      : <span className="ml-1.5 text-[10px] uppercase text-muted-foreground">opcional</span>}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {img ? "Print carregado" : required ? "Tela dos 11 titulares" : "Tela do banco de reservas"}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => pickSlot(key)} disabled={loading || reading}>
                    {img ? "Trocar" : "Enviar"}
                  </Button>
                  {img && (
                    <button
                      onClick={() => removeSlot(key)}
                      disabled={loading || reading}
                      className="text-muted-foreground hover:text-red-400 text-lg leading-none px-1"
                      aria-label={`Remover ${label}`}
                    >×</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => void handleFileChange(e)} />

        {/* ── Analyze button ── */}
        {!ready && (
          <Button className="w-full font-bold" disabled={!canAnalyze || reading} onClick={() => void analyze()}>
            {reading ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Preparando imagem…
              </span>
            ) : loading ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Gemini está lendo {1 + benchCount > 1 ? "seus prints" : "seu print"}…
              </span>
            ) : (
              `Analisar Time${benchCount > 0 ? ` (+${benchCount} banco${benchCount > 1 ? "s" : ""})` : ""}`
            )}
          </Button>
        )}

        {/* ── Error ── */}
        {error && !loading && (
          <div className="bg-destructive/10 border border-destructive/30 rounded-lg p-3 text-sm text-red-400">
            <p className="font-semibold mb-0.5">Erro ao analisar</p>
            <p className="leading-relaxed">{error}</p>
          </div>
        )}

        {/* ── Success ── */}
        {ready && !loading && (
          <div className="space-y-3">
            <div className="bg-primary/5 border border-primary/20 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-primary" />
                <p className="text-sm font-bold text-primary">Análise pronta!</p>
                {ready.formation && (
                  <Badge className="ml-auto bg-primary text-primary-foreground font-mono text-xs">
                    {ready.formation}
                  </Badge>
                )}
              </div>
              {ready.aiAnalysis?.resumoTatico && (
                <p className="text-xs text-white/70 leading-relaxed line-clamp-3">
                  {ready.aiAnalysis.resumoTatico}
                </p>
              )}
            </div>
            <div className="flex gap-3">
              <Button variant="outline" size="sm" className="flex-1" onClick={() => setReady(null)}>
                Ajustar Prints
              </Button>
              <Button size="sm" className="flex-1 font-bold" onClick={confirm}>
                Ver Análise Completa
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
  const speeds: (1 | 1.5 | 2)[] = [1, 1.5, 2];
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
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
          <><VolumeX className="w-3.5 h-3.5" /> Parar</>
        ) : (
          <><Volume2 className="w-3.5 h-3.5" /> Ouvir</>
        )}
      </button>
      {speeds.map(s => (
        <button
          key={s}
          onClick={() => tts.setSpeed(s)}
          className={`text-xs px-2 py-2 rounded-lg border font-mono font-bold transition-all ${
            tts.speed === s
              ? "border-primary/50 bg-primary/10 text-primary"
              : "border-card-border text-muted-foreground hover:border-primary/40 hover:text-white"
          }`}
        >
          {s}x
        </button>
      ))}
    </div>
  );
}

// ── Chat message type ─────────────────────────────────────────────────────────
interface ChatMessage { role: "user" | "model"; text: string; isGreeting?: boolean; }

// ── Main page ─────────────────────────────────────────────────────────────────
export default function Analise() {
  const { user } = useAuth();
  const analysisRef = useRef<HTMLDivElement>(null);
  const [selectedPlayers, setSelectedPlayers] = useState<Player[]>([]);
  const [formation, setFormation] = useState<string>("");
  const [pickerOpen, setPickerOpen]       = useState(false);
  const [pickerSearch, setPickerSearch]   = useState("");
  const [screenshotOpen, setScreenshotOpen] = useState(false);
  const [screenshotPreviewUrl, setScreenshotPreviewUrl]   = useState<string | null>(null);
  const [screenshotImageBase64, setScreenshotImageBase64] = useState<string | null>(null);
  const [screenshotMimeType, setScreenshotMimeType]       = useState<string | null>(null);
  const [screenshotBenchImages, setScreenshotBenchImages] = useState<{ imageBase64: string; mimeType: string }[]>([]);
  const tts = useTTS();

  // ── Chat state ─────────────────────────────────────────────────────────────
  const [chatOpen, setChatOpen]         = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput]       = useState("");
  const [chatLoading, setChatLoading]   = useState(false);
  const chatEndRef                      = useRef<HTMLDivElement>(null);

  // Auto-scroll ao final quando chegam novas mensagens
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, chatLoading]);

  // Hook de voz para o chat
  const voiceChat = useVoiceInput(useCallback((transcript: string) => {
    setChatInput(prev => (prev.trim() ? `${prev} ${transcript}` : transcript));
  }, []));

  function openChat() {
    const firstName = (user as { name?: string; username?: string } | null)?.name?.split(" ")[0]
                   ?? (user as { name?: string; username?: string } | null)?.username
                   ?? "";
    const isScreenshotMode = selectedPlayers.length === 0 && !!screenshotAnalysis;
    const formacaoInfo = formation || screenshotAnalysis?.formation || "não definida";
    const playerCount = isScreenshotMode
      ? (screenshotAnalysis?.players?.length ?? 0)
      : selectedPlayers.length;
    const greeting = isScreenshotMode
      ? `E aí${firstName ? `, ${firstName}` : ""}! Já tô olhando o seu time. Qual é o problema que tá te incomodando?`
      : `E aí${firstName ? `, ${firstName}` : ""}! Vi o seu ${formacaoInfo} aqui. O que tá rolando — tá tomando gol, não faz gols, pressão alta te destrói?`;
    setChatMessages([{ role: "model", text: greeting, isGreeting: true }]);
    setChatOpen(true);
  }

  async function sendChatMessage() {
    const message = chatInput.trim();
    if (!message || chatLoading) return;
    setChatInput("");
    voiceChat.stop();

    const userMsg: ChatMessage = { role: "user", text: message };
    setChatMessages(prev => [...prev, userMsg]);
    setChatLoading(true);

    try {
      const history = chatMessages
        .filter(m => !m.isGreeting)
        .map(m => ({ role: m.role, text: m.text }));

      // Fluxo de print: monta contexto de jogadores com estilos confirmados do banco
      const isScreenshotMode = selectedPlayers.length === 0 && !!screenshotAnalysis;
      const playerContext = isScreenshotMode && screenshotAnalysis?.players?.length
        ? buildSquadContext(screenshotAnalysis.players)
        : undefined;

      const resp = await fetch(api("/teams/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerIds: selectedPlayers.map(p => p.id),
          formation: formation || screenshotAnalysis?.formation || "",
          history,
          message,
          userName: (user as { name?: string; username?: string } | null)?.username,
          ...(playerContext ? { playerContext } : {}),
          // Passa o print para o Gemini poder ver o time durante a conversa
          ...(isScreenshotMode && screenshotImageBase64
            ? { imageBase64: screenshotImageBase64, imageMimeType: screenshotMimeType ?? "image/jpeg" }
            : {}),
          ...(isScreenshotMode && screenshotBenchImages.length > 0
            ? { benchImages: screenshotBenchImages }
            : {}),
        }),
      });
      const data = await resp.json() as { response?: string; error?: string };
      setChatMessages(prev => [...prev, { role: "model", text: data.response ?? "Tive um problema. Tenta de novo." }]);
    } catch {
      setChatMessages(prev => [...prev, { role: "model", text: "Erro na conexão. Tenta de novo." }]);
    } finally {
      setChatLoading(false);
    }
  }

  const { data: formations } = useGetFormations({
    query: { queryKey: getGetFormationsQueryKey() },
  });

  const analyzeTeam = useAnalyzeTeam();
  // Screenshot analysis takes priority over manual analysis
  const [screenshotAnalysis, setScreenshotAnalysis] = useState<AnalysisResult | null>(null);
  const analysis: AnalysisResult | undefined = screenshotAnalysis ?? (analyzeTeam.data as AnalysisResult | undefined);
  const aiAnalysis = analysis?.aiAnalysis ?? null;

  // Indica se o chat tem contexto suficiente (jogadores manuais ou análise de print)
  const canChat = selectedPlayers.length > 0 || !!screenshotAnalysis;

  // ── TTS text assembly ─────────────────────────────────────────────────────
  const ttsText = aiAnalysis
    ? [
        `Relatório APOLO para a formação ${formation || "selecionada"}.`,
        aiAnalysis.resumoTatico,
        aiAnalysis.estiloAtaque,
        aiAnalysis.narrativaFortes,
        aiAnalysis.narrativaAtencao,
        aiAnalysis.diagnosticos && aiAnalysis.diagnosticos.length > 0
          ? aiAnalysis.diagnosticos.map(d => `${d.sintoma}. ${d.causa}. ${d.solucao}`).join(". ")
          : "",
      ].filter(Boolean).join(" ")
    : analysis
    ? `Relatório APOLO. Overall do time: ${analysis.overallRating}.`
    : "";

  // ── Radar chart data ──────────────────────────────────────────────────────
  const chartData = analysis ? [
    { subject: "Ataque",     A: analysis.attackRating,   fullMark: 100 },
    { subject: "Meio-campo", A: analysis.midfieldRating, fullMark: 100 },
    { subject: "Defesa",     A: analysis.defenseRating,  fullMark: 100 },
    { subject: "Química",    A: analysis.chemistryScore, fullMark: 100 },
    { subject: "Geral",      A: analysis.overallRating,  fullMark: 100 },
  ] : [];

  // ── Screenshot analysis handler ───────────────────────────────────────────
  // Called when the screenshot modal returns a full AnalysisResult from Gemini.
  // Saves state, then automatically opens the chat with an AI-generated greeting.
  function handleImageAnalyzed(
    result: AnalysisResult,
    previewUrl: string | null,
    imageBase64: string | null,
    imageMimeType: string | null,
    benchImages: { imageBase64: string; mimeType: string }[],
  ) {
    setScreenshotAnalysis(result);
    setScreenshotPreviewUrl(previewUrl);
    setScreenshotImageBase64(imageBase64);
    setScreenshotMimeType(imageMimeType);
    setScreenshotBenchImages(benchImages);
    if (result.formation) setFormation(result.formation);
    tts.stop();
    // Aguarda o Dialog fechar completamente (animação ~250ms) antes de rolar
    // para a análise — evita a tela preta em mobile causada pelo scroll bloqueado
    // durante a transição do Dialog (especialmente no iOS Safari).
    setTimeout(() => {
      analysisRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 350);
    // Abre o chat automaticamente com greeting gerado pela IA
    void openChatAfterAnalysis(result, imageBase64, imageMimeType, benchImages);
  }

  // Abre o chat após print e busca o primeiro greeting da IA
  async function openChatAfterAnalysis(
    result: AnalysisResult,
    imageBase64: string | null,
    imageMimeType: string | null,
    benchImages: { imageBase64: string; mimeType: string }[],
  ) {
    const firstName = (user as { name?: string; username?: string } | null)?.name?.split(" ")[0]
                   ?? (user as { name?: string; username?: string } | null)?.username
                   ?? "";

    // Monta contexto: jogadores confirmados no banco com estilos reais,
    // separando titulares dos reservas (prints dos bancos)
    const confirmedLines = result.players?.length
      ? buildSquadContext(result.players)
      : "";

    // Jogadores não confirmados: passa SÓ a quantidade, nunca os nomes inventados
    const unconfirmedCount = result.unconfirmedNames?.length ?? 0;
    const unconfirmedNote = unconfirmedCount > 0
      ? `\nATENÇÃO: ${unconfirmedCount} jogador(es) no print não estão cadastrados. Pergunte ao usuário quem são — NÃO mencione nenhum nome.`
      : "";

    const playerContext = [confirmedLines, unconfirmedNote].filter(Boolean).join("\n") || undefined;

    setChatMessages([]);
    setChatOpen(true);
    setChatLoading(true);

    try {
      const resp = await fetch(api("/teams/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerIds: [],
          formation: result.formation || "",
          history: [],
          message: "__APOLO_INIT__",
          userName: firstName || undefined,
          ...(playerContext ? { playerContext } : {}),
          ...(imageBase64 ? { imageBase64, imageMimeType: imageMimeType ?? "image/jpeg" } : {}),
          ...(benchImages.length > 0 ? { benchImages } : {}),
        }),
      });
      const data = await resp.json() as { response?: string; error?: string };
      const greeting = data.response ?? `E aí${firstName ? `, ${firstName}` : ""}! Tô vendo o seu time. Me conta o problema.`;
      setChatMessages([{ role: "model", text: greeting, isGreeting: true }]);
    } catch {
      setChatMessages([{ role: "model", text: `E aí${firstName ? `, ${firstName}` : ""}! Tô vendo o seu time. Me conta o problema.`, isGreeting: true }]);
    } finally {
      setChatLoading(false);
    }
  }

  function handleAnalyze() {
    if (selectedPlayers.length === 0 || !formation) return;
    tts.stop();
    setScreenshotAnalysis(null); // clear screenshot result so manual analysis shows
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

            {selectedPlayers.length > 0 ? (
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
              {/* Botão de chat — abre conversa com APOLO */}
              <Button
                variant="outline"
                className="w-full font-bold border-primary/30 text-primary hover:bg-primary/5"
                size="lg"
                onClick={openChat}
                disabled={!canChat}
              >
                <MessageCircle className="w-5 h-5 mr-2" /> Conversar com APOLO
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
            <div ref={analysisRef} className="bg-card border border-primary/30 rounded-xl overflow-hidden shadow-[0_0_24px_rgba(34,197,94,0.12)]">

              {/* Print fixado — só aparece no fluxo de screenshot */}
              {screenshotPreviewUrl && (
                <div className="border-b border-primary/20 bg-black/30 p-3">
                  <p className="text-[10px] text-primary/60 font-semibold uppercase tracking-widest mb-2">Print analisado</p>
                  <img
                    src={screenshotPreviewUrl}
                    alt="Print do time"
                    className="w-full max-h-48 object-contain rounded-lg border border-card-border"
                  />
                </div>
              )}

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

                    {/* ── SVG Pitch heatmap ─────────────────────────────── */}
                    {aiAnalysis.setores && (
                      <TacticalPitch
                        ataque={aiAnalysis.setores.ataque}
                        meioCampo={aiAnalysis.setores.meioCampo}
                        defesa={aiAnalysis.setores.defesa}
                      />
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

                    {/* Prose strengths */}
                    {(aiAnalysis.narrativaFortes || (aiAnalysis.pontosFortes?.length ?? 0) > 0) && (
                      <AnalysisSection
                        icon={<Star className="w-full h-full" />}
                        title="O que esse time faz bem"
                        accentColor="#22c55e"
                      >
                        {aiAnalysis.narrativaFortes
                          ? <p className="leading-relaxed">{aiAnalysis.narrativaFortes}</p>
                          : <ul className="space-y-1.5">
                              {aiAnalysis.pontosFortes?.map((item, i) => (
                                <li key={i} className="flex items-start gap-2">
                                  <ChevronRight className="w-3.5 h-3.5 text-green-500 flex-shrink-0 mt-0.5" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                        }
                      </AnalysisSection>
                    )}

                    {/* Prose concerns */}
                    {(aiAnalysis.narrativaAtencao || (aiAnalysis.pontosAtencao?.length ?? 0) > 0) && (
                      <AnalysisSection
                        icon={<AlertTriangle className="w-full h-full" />}
                        title="O que vai travar esse time"
                        accentColor="#f59e0b"
                      >
                        {aiAnalysis.narrativaAtencao
                          ? <p className="leading-relaxed">{aiAnalysis.narrativaAtencao}</p>
                          : <ul className="space-y-1.5">
                              {aiAnalysis.pontosAtencao?.map((item, i) => (
                                <li key={i} className="flex items-start gap-2">
                                  <ChevronRight className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 mt-0.5" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                        }
                      </AnalysisSection>
                    )}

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

      {/* ── Chat com APOLO ───────────────────────────────────────────────── */}
      {chatOpen && (
        <div className="bg-card border border-primary/30 rounded-xl overflow-hidden shadow-[0_0_24px_rgba(34,197,94,0.12)]">
          {/* Header */}
          <div className="bg-primary/8 border-b border-primary/20 px-5 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-primary" />
              <h3 className="font-black text-sm uppercase tracking-widest text-primary">Chat com APOLO</h3>
            </div>
            <button
              onClick={() => setChatOpen(false)}
              className="text-muted-foreground hover:text-white text-xl leading-none transition-colors"
              aria-label="Fechar chat"
            >×</button>
          </div>

          {/* Messages */}
          <div className="p-4 space-y-3 max-h-80 overflow-y-auto">
            {chatMessages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[82%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                  msg.role === "user"
                    ? "bg-primary text-black font-medium rounded-br-sm"
                    : "bg-gray-800/80 text-gray-100 rounded-bl-sm border border-gray-700/40"
                }`}>
                  {msg.text}
                </div>
              </div>
            ))}
            {chatLoading && (
              <div className="flex justify-start">
                <div className="bg-gray-800/80 border border-gray-700/40 px-4 py-2.5 rounded-2xl rounded-bl-sm">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" />
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Input */}
          <div className="border-t border-card-border p-3 flex items-center gap-2">
            {voiceChat.supported && (
              <button
                onClick={voiceChat.listening ? voiceChat.stop : voiceChat.start}
                className={`p-2 rounded-lg transition-colors flex-shrink-0 ${
                  voiceChat.listening
                    ? "text-red-400 bg-red-500/10 hover:bg-red-500/15"
                    : "text-muted-foreground hover:text-white hover:bg-white/5"
                }`}
                title={voiceChat.listening ? "Parar microfone" : "Falar"}
              >
                {voiceChat.listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
            <input
              value={chatInput}
              onChange={e => setChatInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendChatMessage();
                }
              }}
              placeholder={voiceChat.interim || "Descreve o problema do teu time…"}
              className="flex-1 bg-background border border-card-border rounded-lg px-3 py-2 text-sm text-white placeholder-muted-foreground focus:outline-none focus:border-primary/50 transition-colors"
            />
            <button
              onClick={() => void sendChatMessage()}
              disabled={!chatInput.trim() || chatLoading}
              className="p-2 bg-primary hover:bg-primary/90 disabled:opacity-40 text-black rounded-lg transition-colors flex-shrink-0"
              title="Enviar"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Screenshot modal */}
      <ScreenshotUploadModal
        open={screenshotOpen}
        onClose={() => setScreenshotOpen(false)}
        onAnalyzed={handleImageAnalyzed}
      />
    </div>
  );
}

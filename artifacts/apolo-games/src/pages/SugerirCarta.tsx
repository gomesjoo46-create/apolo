import React, { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import { LoginModal } from "@/components/auth/LoginModal";
import { useGetPlayers, getGetPlayersQueryKey } from "@workspace/api-client-react";
import { useDebounce } from "@/hooks/use-debounce";
import {
  Search, Upload, ImagePlus, Loader2, Sparkles, Pencil, X,
  CheckCircle2, AlertCircle, ChevronDown, ChevronUp,
} from "lucide-react";
import { toast } from "sonner";
import { ApoloCard } from "@/components/ApoloCard";

const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;

// ── Constants ──────────────────────────────────────────────────────────────────

const SUGGESTION_VARIANTS = [
  "Base", "Destaque", "Big Time", "Show Time", "Épico", "Lenda", "Contrato Selecionado",
] as const;

const GROWTH_TYPES = ["Explosivo", "Equilibrado", "Fixo"] as const;

const VARIANT_COLORS: Record<string, string> = {
  "Base":                 "#6b7280",
  "Destaque":             "#3b82f6",
  "Big Time":             "#a855f7",
  "Show Time":            "#06b6d4",
  "Épico":                "#f59e0b",
  "Lenda":                "#ef4444",
  "Contrato Selecionado": "#22c55e",
};

// Aggregate stats (the 6 summary bars shown on the card)
const STAT_FIELDS = ["overall", "pace", "shooting", "passing", "dribbling", "defending", "physical"] as const;
type StatField = typeof STAT_FIELDS[number];
const STAT_LABELS: Record<StatField, string> = {
  overall:   "Overall",
  pace:      "Ritmo (PAC)",
  shooting:  "Finalização (SHO)",
  passing:   "Passe (PAS)",
  dribbling: "Drible (DRI)",
  defending: "Defesa (DEF)",
  physical:  "Físico (PHY)",
};

// Individual detailed stats (the sub-attributes inside each category)
const ATTACKING_FIELDS = [
  "offensiveTalent", "ballControl", "dribble", "tightPossession",
  "lowPass", "loftedPass", "finishing", "heading", "setPlayTaking", "curl",
] as const;
type AttackingField = typeof ATTACKING_FIELDS[number];
const ATTACKING_LABELS: Record<AttackingField, string> = {
  offensiveTalent: "Talento Ofensivo",
  ballControl:     "Controle de Bola",
  dribble:         "Drible",
  tightPossession: "Condução Firme",
  lowPass:         "Passe Rasteiro",
  loftedPass:      "Passe Alto",
  finishing:       "Finalização",
  heading:         "Cabeçada",
  setPlayTaking:   "Cobr. Bola Parada",
  curl:            "Curva",
};

const ATHLETIC_FIELDS = [
  "speed", "acceleration", "kickingPower", "jump", "physicalContact", "balance", "stamina",
] as const;
type AthleticField = typeof ATHLETIC_FIELDS[number];
const ATHLETIC_LABELS: Record<AthleticField, string> = {
  speed:           "Velocidade",
  acceleration:    "Aceleração",
  kickingPower:    "Força do Chute",
  jump:            "Salto",
  physicalContact: "Contato Físico",
  balance:         "Equilíbrio",
  stamina:         "Resistência",
};

const DEFENSIVE_FIELDS = [
  "defensiveTalent", "defensiveEngagement", "tackle", "aggression",
  "goalkeepingTalent", "goalkeepingFirmness",
] as const;
type DefensiveField = typeof DEFENSIVE_FIELDS[number];
const DEFENSIVE_LABELS: Record<DefensiveField, string> = {
  defensiveTalent:     "Talento Defensivo",
  defensiveEngagement: "Dedicação Def.",
  tackle:              "Desarme",
  aggression:          "Agressividade",
  goalkeepingTalent:   "Talento de GO",
  goalkeepingFirmness: "Firmeza do GO",
};

const PDI_FIELDS = ["pdiPas", "pdiDri", "pdiDes", "pdiPer", "pdiAer", "pdiDef"] as const;
type PdiField = typeof PDI_FIELDS[number];
const PDI_LABELS: Record<PdiField, string> = {
  pdiPas: "PAS", pdiDri: "DRI", pdiDes: "DES",
  pdiPer: "PER", pdiAer: "AER", pdiDef: "DEF",
};

type DetailedStatField = AttackingField | AthleticField | DefensiveField | PdiField;
const ALL_DETAILED_FIELDS: readonly DetailedStatField[] = [
  ...ATTACKING_FIELDS, ...ATHLETIC_FIELDS, ...DEFENSIVE_FIELDS, ...PDI_FIELDS,
];

// ── Types ──────────────────────────────────────────────────────────────────────

type MySubmission = {
  id: number; variant: string; overall: number | null;
  status: string; rejectionReason: string | null;
  createdAt: string; playerName: string; playerClub: string;
};

// Shape of what the backend returns from /api/cards/analyze-image
type AIResult = {
  // Identification
  playerName:  string | null;
  position:    string | null;
  nationality: string | null;
  club:        string | null;
  // Card meta
  variant:  string | null;
  overall:  number | null;
  // Aggregate bars
  pace: number | null; shooting: number | null; passing: number | null;
  dribbling: number | null; defending: number | null; physical: number | null;
  // Individual stats (nested groups)
  attacking: Record<AttackingField, number | null>;
  athletic:  Record<AthleticField,  number | null>;
  defensive: Record<DefensiveField, number | null>;
  pdi:       { pas: number|null; dri: number|null; des: number|null; per: number|null; aer: number|null; def: number|null };
  // Other
  skills:     string[];
  growthType: string | null;
  confidence: "high" | "medium" | "low";
};

// ── Helpers ────────────────────────────────────────────────────────────────────

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(",")[1] ?? "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function emptyDetailedStats(): Record<DetailedStatField, string> {
  return Object.fromEntries(ALL_DETAILED_FIELDS.map(f => [f, ""])) as Record<DetailedStatField, string>;
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function NumInput({
  label, value, onChange, required, highlight, placeholder, min, max,
}: {
  label: string; value: string;
  onChange: (v: string) => void;
  required?: boolean; highlight?: boolean; placeholder?: string;
  min?: number; max?: number;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-gray-400 uppercase tracking-wide truncate">
        {label}{required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        required={required}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder ?? "—"}
        className={`w-full bg-gray-900 border rounded-lg px-3 py-2 text-sm text-white focus:outline-none transition-colors ${
          highlight && value ? "border-green-500/60 focus:border-green-400" : "border-gray-700 focus:border-green-500"
        }`}
      />
    </div>
  );
}

function SkillsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");
  function add() {
    const s = draft.trim();
    if (s && !value.includes(s)) onChange([...value, s]);
    setDraft("");
  }
  return (
    <div className="space-y-2">
      <label className="text-xs text-gray-400 uppercase tracking-wide block">Habilidades da Carta</label>
      <div className="flex gap-2">
        <input
          value={draft} onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
          placeholder="Ex: Dribble Giratório…"
          className="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:border-green-500 focus:outline-none"
        />
        <button type="button" onClick={add}
          className="px-3 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 text-sm rounded-lg transition-colors">
          + Add
        </button>
      </div>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map(skill => (
            <span key={skill} className="flex items-center gap-1 px-2 py-1 bg-gray-800 rounded-md text-xs text-gray-300">
              {skill}
              <button type="button" onClick={() => onChange(value.filter(s => s !== skill))}
                className="text-gray-500 hover:text-red-400 leading-none">×</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cfg: Record<string, string> = {
    pending:  "bg-yellow-500/15 text-yellow-400 border-yellow-500/30",
    approved: "bg-green-500/15 text-green-400 border-green-500/30",
    rejected: "bg-red-500/15 text-red-400 border-red-500/30",
  };
  const label: Record<string, string> = { pending: "Pendente", approved: "Aprovada", rejected: "Rejeitada" };
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${cfg[status] ?? "bg-gray-800 text-gray-400"}`}>
      {label[status] ?? status}
    </span>
  );
}

// ── Image upload step ──────────────────────────────────────────────────────────

function ImageUploadStep({
  onAnalyzed, onSkip,
}: {
  onAnalyzed: (result: AIResult, previewUrl: string) => void;
  onSkip: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    if (!file.type.startsWith("image/")) { setError("Arquivo deve ser uma imagem."); return; }
    if (file.size > 8 * 1024 * 1024) { setError("Imagem muito grande (máx. 8 MB)."); return; }
    setError(null);
    setPreview(URL.createObjectURL(file));
    setSelectedFile(file);
  }

  async function analyze() {
    if (!selectedFile) return;
    setAnalyzing(true); setError(null);
    try {
      const base64 = await fileToBase64(selectedFile);
      const res = await fetch(api("/cards/analyze-image"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: base64, mimeType: selectedFile.type }),
      });
      const json = await res.json() as { success?: boolean; data?: AIResult; error?: string };
      if (!res.ok || !json.success || !json.data) throw new Error(json.error ?? "Falha na análise da imagem");
      onAnalyzed(json.data, preview ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao analisar a imagem");
    } finally {
      setAnalyzing(false);
    }
  }

  function clearImage() {
    setPreview(null); setSelectedFile(null); setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div className="space-y-5">
      <div
        className={`relative border-2 border-dashed rounded-2xl transition-all duration-200 ${
          dragging ? "border-green-400 bg-green-500/10" : "border-gray-700 bg-gray-900/50 hover:border-gray-600"
        }`}
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => {
          e.preventDefault(); setDragging(false);
          const file = e.dataTransfer.files[0]; if (file) void handleFile(file);
        }}
      >
        {preview ? (
          <div className="relative p-4">
            <img src={preview} alt="Preview" className="w-full max-h-72 object-contain rounded-xl" />
            <button type="button" onClick={clearImage}
              className="absolute top-6 right-6 bg-gray-900/80 hover:bg-gray-800 rounded-full p-1.5 text-gray-400 hover:text-white transition-colors">
              <X className="w-4 h-4" />
            </button>
            {selectedFile && <p className="text-xs text-gray-500 text-center mt-2">{selectedFile.name}</p>}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-12 px-6 text-center cursor-pointer"
            onClick={() => inputRef.current?.click()}>
            <div className="w-14 h-14 rounded-2xl bg-green-500/10 border border-green-500/20 flex items-center justify-center mb-4">
              <ImagePlus className="w-7 h-7 text-green-400" />
            </div>
            <p className="text-white font-semibold text-sm mb-1">Arraste o print aqui ou clique para selecionar</p>
            <p className="text-gray-500 text-xs">PNG, JPG ou WEBP — máx. 8 MB</p>
          </div>
        )}
        <input ref={inputRef} type="file" accept="image/*" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) void handleFile(f); }} />
      </div>

      {error && (
        <div className="flex items-center gap-2 px-3 py-2.5 bg-red-500/10 border border-red-500/30 rounded-xl">
          <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
          <p className="text-sm text-red-300">{error}</p>
        </div>
      )}

      <div className="flex gap-3">
        <button type="button" onClick={() => void analyze()} disabled={!selectedFile || analyzing}
          className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-sm bg-green-500 hover:bg-green-400 text-black transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
          {analyzing ? <><Loader2 className="w-4 h-4 animate-spin" /> Analisando com IA…</> : <><Sparkles className="w-4 h-4" /> Reconhecer Carta com IA</>}
        </button>
        <button type="button" onClick={onSkip} disabled={analyzing}
          className="flex items-center gap-2 px-4 py-3 rounded-xl font-medium text-sm border border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 transition-colors disabled:opacity-40">
          <Pencil className="w-4 h-4" /> Preencher manualmente
        </button>
      </div>
      <p className="text-xs text-gray-600 text-center">
        O Gemini lê a imagem e preenche o formulário automaticamente. Você pode revisar e corrigir antes de enviar.
      </p>
    </div>
  );
}

// ── AI result banner ───────────────────────────────────────────────────────────

function AIBanner({ result, previewUrl, onClear }: { result: AIResult; previewUrl: string; onClear: () => void }) {
  const cc = result.confidence === "high" ? "#22c55e" : result.confidence === "medium" ? "#f59e0b" : "#ef4444";
  const cl = result.confidence === "high" ? "Alta" : result.confidence === "medium" ? "Média" : "Baixa";
  return (
    <div className="bg-green-500/8 border border-green-500/25 rounded-2xl p-4 flex items-start gap-4">
      {previewUrl && (
        <img src={previewUrl} alt="Print da carta" className="w-16 h-16 object-cover rounded-xl flex-shrink-0 border border-gray-700" />
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1 flex-wrap">
          <CheckCircle2 className="w-4 h-4 text-green-400 flex-shrink-0" />
          <p className="text-sm font-semibold text-green-300">Carta reconhecida pela IA</p>
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
            style={{ backgroundColor: `${cc}20`, color: cc, border: `1px solid ${cc}50` }}>
            Confiança {cl}
          </span>
        </div>
        {(result.position || result.nationality || result.club) && (
          <p className="text-xs text-gray-500 mb-1">
            {[result.position, result.nationality, result.club].filter(Boolean).join(" · ")}
          </p>
        )}
        <p className="text-xs text-gray-400">Verifique os campos abaixo e corrija se necessário antes de enviar.</p>
      </div>
      <button type="button" onClick={onClear} className="text-gray-600 hover:text-gray-400 transition-colors flex-shrink-0">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

// ── Detailed stats section (individual attributes) ─────────────────────────────

function DetailedStatsSection({
  attacking, athletic, defensive, pdi,
  onChangeAttacking, onChangeAthletic, onChangeDefensive, onChangePdi,
  aiHighlight,
}: {
  attacking:  Record<AttackingField,  string>;
  athletic:   Record<AthleticField,   string>;
  defensive:  Record<DefensiveField,  string>;
  pdi:        Record<PdiField,        string>;
  onChangeAttacking:  (f: AttackingField,  v: string) => void;
  onChangeAthletic:   (f: AthleticField,   v: string) => void;
  onChangeDefensive:  (f: DefensiveField,  v: string) => void;
  onChangePdi:        (f: PdiField,        v: string) => void;
  aiHighlight: Set<string>;
}) {
  const [open, setOpen] = useState(true);

  const groupBg = "bg-gray-950/60 rounded-xl p-3 space-y-2";
  const groupTitle = (label: string, color: string) => (
    <p className="text-[11px] font-bold uppercase tracking-widest mb-2" style={{ color }}>{label}</p>
  );

  return (
    <section className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-5 py-4 hover:bg-gray-800/50 transition-colors"
      >
        <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-widest">
          Atributos Individuais
        </h2>
        <div className="flex items-center gap-2 text-gray-500">
          <span className="text-xs">
            {aiHighlight.size > 0 ? `${aiHighlight.size} preenchidos pela IA` : "opcionais"}
          </span>
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {open && (
        <div className="px-5 pb-5 space-y-4">
          {aiHighlight.size > 0 && (
            <p className="text-xs text-green-400/80 -mt-1">
              Campos com borda verde foram preenchidos automaticamente — revise antes de enviar.
            </p>
          )}

          {/* Attacking */}
          <div className={groupBg}>
            {groupTitle("⚡ Atacante", "#f59e0b")}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {ATTACKING_FIELDS.map(f => (
                <NumInput key={f} label={ATTACKING_LABELS[f]} value={attacking[f]}
                  onChange={v => onChangeAttacking(f, v)} highlight={aiHighlight.has(f)} />
              ))}
            </div>
          </div>

          {/* Athletic */}
          <div className={groupBg}>
            {groupTitle("🏃 Atletismo", "#3b82f6")}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ATHLETIC_FIELDS.map(f => (
                <NumInput key={f} label={ATHLETIC_LABELS[f]} value={athletic[f]}
                  onChange={v => onChangeAthletic(f, v)} highlight={aiHighlight.has(f)} />
              ))}
            </div>
          </div>

          {/* Defensive */}
          <div className={groupBg}>
            {groupTitle("🛡 Defesa", "#6b7280")}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {DEFENSIVE_FIELDS.map(f => (
                <NumInput key={f} label={DEFENSIVE_LABELS[f]} value={defensive[f]}
                  onChange={v => onChangeDefensive(f, v)} highlight={aiHighlight.has(f)} />
              ))}
            </div>
          </div>

          {/* PDI */}
          <div className={groupBg}>
            {groupTitle("📊 Pontos de Desenvolvimento (PDI)", "#a855f7")}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {PDI_FIELDS.map(f => (
                <NumInput key={f} label={PDI_LABELS[f]} value={pdi[f]}
                  onChange={v => onChangePdi(f, v)} highlight={aiHighlight.has(f)} />
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────

export default function SugerirCarta() {
  const { isAuthenticated, isLoading: authLoading, token } = useAuth();
  const [showLogin, setShowLogin] = useState(false);

  type FlowStep = "image" | "confirm" | "form";
  const [flowStep, setFlowStep] = useState<FlowStep>("image");
  // Player auto-matched from DB during AI analysis (used in confirm step)
  const [autoMatchedPlayer, setAutoMatchedPlayer] = useState<{ id: number; name: string; club: string } | null>(null);
  const [aiResult, setAiResult] = useState<AIResult | null>(null);
  const [aiPreviewUrl, setAiPreviewUrl] = useState<string>("");

  // Player search
  const [search, setSearch] = useState("");
  const [selectedPlayer, setSelectedPlayer] = useState<{ id: number; name: string; club: string } | null>(null);
  const debouncedSearch = useDebounce(search, 300);
  const { data: searchResults } = useGetPlayers(
    { search: debouncedSearch || undefined, limit: 8 },
    { query: { queryKey: getGetPlayersQueryKey({ search: debouncedSearch || undefined, limit: 8 }), enabled: !!debouncedSearch } }
  );

  // Aggregate stats
  const [variant, setVariant] = useState<string>("Destaque");
  const [stats, setStats] = useState<Record<StatField, string>>(
    Object.fromEntries(STAT_FIELDS.map(f => [f, ""])) as Record<StatField, string>
  );
  const [maxStats, setMaxStats] = useState<Record<StatField, string>>(
    Object.fromEntries(STAT_FIELDS.map(f => [f, ""])) as Record<StatField, string>
  );
  const [growthType, setGrowthType] = useState<string>("");
  const [skills, setSkills] = useState<string[]>([]);

  // Individual stats
  const [attacking,  setAttacking]  = useState<Record<AttackingField,  string>>(
    Object.fromEntries(ATTACKING_FIELDS.map(f => [f, ""])) as Record<AttackingField, string>
  );
  const [athletic,   setAthletic]   = useState<Record<AthleticField,   string>>(
    Object.fromEntries(ATHLETIC_FIELDS.map(f => [f, ""])) as Record<AthleticField, string>
  );
  const [defensive,  setDefensive]  = useState<Record<DefensiveField,  string>>(
    Object.fromEntries(DEFENSIVE_FIELDS.map(f => [f, ""])) as Record<DefensiveField, string>
  );
  const [pdi, setPdi] = useState<Record<PdiField, string>>(
    Object.fromEntries(PDI_FIELDS.map(f => [f, ""])) as Record<PdiField, string>
  );

  const [submitting, setSubmitting] = useState(false);

  // My submissions
  const [mySubmissions, setMySubmissions] = useState<MySubmission[]>([]);
  const [myTab, setMyTab] = useState(false);

  const loadMySubmissions = useCallback(async () => {
    if (!token) return;
    const r = await fetch(api("/suggestions/my"), { headers: { Authorization: `Bearer ${token}` } });
    const d = await r.json() as { suggestions?: MySubmission[] };
    setMySubmissions(d.suggestions ?? []);
  }, [token]);

  useEffect(() => { if (isAuthenticated) void loadMySubmissions(); }, [isAuthenticated, loadMySubmissions]);

  // ── AI result → populate form ────────────────────────────────────────────────
  function handleAIResult(result: AIResult, previewUrl: string) {
    setAiResult(result);
    setAiPreviewUrl(previewUrl);

    // Aggregate stats
    const newStats = { ...stats };
    for (const f of STAT_FIELDS) {
      const v = result[f as keyof AIResult];
      newStats[f] = (v != null && typeof v === "number") ? String(v) : "";
    }
    setStats(newStats);

    // Variant
    if (result.variant && SUGGESTION_VARIANTS.includes(result.variant as typeof SUGGESTION_VARIANTS[number])) {
      setVariant(result.variant);
    }

    // Skills & growth
    if (result.skills?.length > 0) setSkills(result.skills);
    if (result.growthType && ["Explosivo", "Equilibrado", "Fixo"].includes(result.growthType)) {
      setGrowthType(result.growthType);
    }

    // Individual stats — attacking
    if (result.attacking) {
      setAttacking(Object.fromEntries(
        ATTACKING_FIELDS.map(f => [f, result.attacking[f] != null ? String(result.attacking[f]) : ""])
      ) as Record<AttackingField, string>);
    }

    // Individual stats — athletic
    if (result.athletic) {
      setAthletic(Object.fromEntries(
        ATHLETIC_FIELDS.map(f => [f, result.athletic[f] != null ? String(result.athletic[f]) : ""])
      ) as Record<AthleticField, string>);
    }

    // Individual stats — defensive
    if (result.defensive) {
      setDefensive(Object.fromEntries(
        DEFENSIVE_FIELDS.map(f => [f, result.defensive[f] != null ? String(result.defensive[f]) : ""])
      ) as Record<DefensiveField, string>);
    }

    // PDI — mapped from pdi.pas / pdi.dri etc.
    if (result.pdi) {
      setPdi({
        pdiPas: result.pdi.pas != null ? String(result.pdi.pas) : "",
        pdiDri: result.pdi.dri != null ? String(result.pdi.dri) : "",
        pdiDes: result.pdi.des != null ? String(result.pdi.des) : "",
        pdiPer: result.pdi.per != null ? String(result.pdi.per) : "",
        pdiAer: result.pdi.aer != null ? String(result.pdi.aer) : "",
        pdiDef: result.pdi.def != null ? String(result.pdi.def) : "",
      });
    }

    // Exact name lookup — only accept if DB name matches AI name exactly (case-insensitive)
    // No fuzzy/partial matching to prevent wrong player associations (e.g. "Patrick Vieira" → "Leo Vieira")
    if (result.playerName) {
      setSearch(result.playerName);
      void (async () => {
        try {
          const res = await fetch(api(`/players?search=${encodeURIComponent(result.playerName)}&limit=10`));
          const data = await res.json() as { players?: { id: number; name: string; club: string }[] };
          const aiNameLower = result.playerName.trim().toLowerCase();
          // Only accept an exact case-insensitive full-name match
          const exact = data.players?.find(p => p.name.toLowerCase() === aiNameLower) ?? null;
          setAutoMatchedPlayer(exact);
        } catch {
          setAutoMatchedPlayer(null);
        }
      })();
    } else {
      setAutoMatchedPlayer(null);
    }

    setFlowStep("confirm");
  }

  function resetForm() {
    setAiResult(null); setAiPreviewUrl(""); setAutoMatchedPlayer(null);
    setSelectedPlayer(null); setSearch("");
    setStats(Object.fromEntries(STAT_FIELDS.map(f => [f, ""])) as Record<StatField, string>);
    setMaxStats(Object.fromEntries(STAT_FIELDS.map(f => [f, ""])) as Record<StatField, string>);
    setGrowthType(""); setSkills([]); setVariant("Destaque");
    setAttacking(Object.fromEntries(ATTACKING_FIELDS.map(f => [f, ""])) as Record<AttackingField, string>);
    setAthletic(Object.fromEntries(ATHLETIC_FIELDS.map(f => [f, ""])) as Record<AthleticField, string>);
    setDefensive(Object.fromEntries(DEFENSIVE_FIELDS.map(f => [f, ""])) as Record<DefensiveField, string>);
    setPdi(Object.fromEntries(PDI_FIELDS.map(f => [f, ""])) as Record<PdiField, string>);
    setFlowStep("image");
  }

  // ── Submit ───────────────────────────────────────────────────────────────────
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlayer && !aiResult?.playerName) {
      toast.error("Selecione um jogador");
      return;
    }
    setSubmitting(true);
    try {
      const body: Record<string, unknown> = {
        variant,
        growthType: growthType || null,
        skills,
      };
      // Use DB-matched player if available, otherwise send exact AI name for server-side exact match / creation
      if (selectedPlayer) {
        body.playerId = selectedPlayer.id;
      } else if (aiResult?.playerName) {
        body.playerName = aiResult.playerName;
        // Pass position so backend can create a correct player record if needed
        if (aiResult.position) body.playerPosition = aiResult.position;
      }
      // Attach the AI-analyzed card screenshot so admin can see the source
      if (aiPreviewUrl) body.screenshotUrl = aiPreviewUrl;

      // Aggregate stats
      for (const f of STAT_FIELDS) {
        if (stats[f]) body[f] = Number(stats[f]);
        const max = maxStats[f];
        if (max) body[`max${f.charAt(0).toUpperCase()}${f.slice(1)}`] = Number(max);
      }

      // Build detailedStats payload (only include non-empty fields)
      const det: Record<string, unknown> = {};

      const atkObj: Record<string, number> = {};
      for (const f of ATTACKING_FIELDS) if (attacking[f]) atkObj[f] = Number(attacking[f]);
      if (Object.keys(atkObj).length) det.attacking = atkObj;

      const athObj: Record<string, number> = {};
      for (const f of ATHLETIC_FIELDS) if (athletic[f]) athObj[f] = Number(athletic[f]);
      if (Object.keys(athObj).length) det.athletic = athObj;

      const defObj: Record<string, number> = {};
      for (const f of DEFENSIVE_FIELDS) if (defensive[f]) defObj[f] = Number(defensive[f]);
      if (Object.keys(defObj).length) det.defensive = defObj;

      const pdiObj: Record<string, number> = {};
      const pdiKeyMap: Record<PdiField, string> = { pdiPas:"pas", pdiDri:"dri", pdiDes:"des", pdiPer:"per", pdiAer:"aer", pdiDef:"def" };
      for (const f of PDI_FIELDS) if (pdi[f]) pdiObj[pdiKeyMap[f]] = Number(pdi[f]);
      if (Object.keys(pdiObj).length) det.pdi = pdiObj;

      if (Object.keys(det).length) body.detailedStats = det;

      const r = await fetch(api("/suggestions"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const d = await r.json() as { id?: number; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Erro ao enviar");
      toast.success("Sugestão enviada! Aguarde aprovação do admin.");
      resetForm();
      void loadMySubmissions();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar sugestão");
    } finally {
      setSubmitting(false);
    }
  }

  // ── Auth loading/gate ────────────────────────────────────────────────────────
  if (authLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="animate-spin w-8 h-8 border-4 border-green-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="flex items-center justify-center h-full flex-col gap-6 p-8">
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-green-500/10 flex items-center justify-center">
            <span className="text-3xl">🃏</span>
          </div>
          <h1 className="text-2xl font-bold text-white mb-2">Sugerir Carta</h1>
          <p className="text-gray-400 text-sm leading-relaxed">
            Encontrou um card no jogo? Envie os atributos para a comunidade. Faça login para contribuir.
          </p>
        </div>
        <button onClick={() => setShowLogin(true)}
          className="px-6 py-3 bg-green-500 hover:bg-green-400 text-black font-bold rounded-xl transition-colors">
          Entrar / Criar Conta
        </button>
        {showLogin && <LoginModal onClose={() => setShowLogin(false)} onSuccess={() => setShowLogin(false)} />}
      </div>
    );
  }

  // ── Compute which fields were AI-filled ──────────────────────────────────────
  const accentColor = VARIANT_COLORS[variant] ?? "#6b7280";

  const aiAggrFields = new Set<string>(aiResult ? STAT_FIELDS.filter(f => {
    const v = aiResult[f as keyof AIResult];
    return v != null && typeof v === "number";
  }) : []);

  const aiDetailedFields = new Set<string>(aiResult ? [
    ...ATTACKING_FIELDS.filter(f => aiResult.attacking?.[f] != null),
    ...ATHLETIC_FIELDS.filter(f => aiResult.athletic?.[f] != null),
    ...DEFENSIVE_FIELDS.filter(f => aiResult.defensive?.[f] != null),
    ...PDI_FIELDS.filter(f => {
      const pdiKeyMap: Record<PdiField, keyof NonNullable<AIResult["pdi"]>> = { pdiPas:"pas", pdiDri:"dri", pdiDes:"des", pdiPer:"per", pdiAer:"aer", pdiDef:"def" };
      return aiResult.pdi?.[pdiKeyMap[f]] != null;
    }),
  ] : []);

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto w-full">
      {/* Header + tabs */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Sugerir Carta</h1>
          <p className="text-gray-400 text-sm mt-0.5">
            Preencha os dados do card como aparece no eFootball. Sua sugestão será revisada antes de publicar.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button onClick={() => { setMyTab(false); if (flowStep === "form" && !aiResult) setFlowStep("image"); }}
            className={`text-sm px-3 py-1.5 rounded-lg transition-colors ${!myTab ? "bg-green-500/20 text-green-400 font-medium" : "text-gray-500 hover:text-gray-300"}`}>
            Nova Sugestão
          </button>
          <button onClick={() => setMyTab(true)}
            className={`text-sm px-3 py-1.5 rounded-lg transition-colors ${myTab ? "bg-green-500/20 text-green-400 font-medium" : "text-gray-500 hover:text-gray-300"}`}>
            Minhas {mySubmissions.length > 0 && `(${mySubmissions.length})`}
          </button>
        </div>
      </div>

      {/* ── My Submissions tab ─────────────────────────────────────────────────── */}
      {myTab ? (
        <div className="space-y-4">
          {mySubmissions.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              <p>Você ainda não enviou nenhuma sugestão.</p>
            </div>
          ) : mySubmissions.map(s => (
            s.status === "approved" ? (
              <div key={s.id} className="bg-gray-900 border border-green-500/20 rounded-2xl p-4">
                <div className="flex items-start gap-4 flex-col sm:flex-row">
                  <div className="w-full sm:w-44 flex-shrink-0">
                    <ApoloCard name={s.playerName} club={s.playerClub} position="" overall={s.overall ?? 0} variant={s.variant} />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <StatusBadge status={s.status} />
                      <span className="text-xs text-gray-500">{new Date(s.createdAt).toLocaleDateString("pt-BR")}</span>
                    </div>
                    <div>
                      <p className="text-white font-semibold">{s.playerName}</p>
                      <p className="text-sm text-gray-400">{s.playerClub}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      <span className="px-2 py-0.5 rounded-full border font-medium"
                        style={{ borderColor: `${VARIANT_COLORS[s.variant] ?? "#6b7280"}50`, color: VARIANT_COLORS[s.variant] ?? "#6b7280", backgroundColor: `${VARIANT_COLORS[s.variant] ?? "#6b7280"}12` }}>
                        {s.variant}
                      </span>
                      <span className="px-2 py-0.5 rounded-full border border-gray-700 text-gray-400">OVR {s.overall ?? "—"}</span>
                    </div>
                    <p className="text-xs text-green-400 mt-1">✓ Aprovada e publicada no catálogo</p>
                  </div>
                </div>
              </div>
            ) : (
              <div key={s.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: VARIANT_COLORS[s.variant] ?? "#6b7280" }} />
                  <div className="min-w-0">
                    <p className="text-white font-medium truncate">
                      {s.playerName} <span className="text-gray-500 text-sm">· {s.playerClub}</span>
                    </p>
                    <p className="text-xs text-gray-500">{s.variant} · OVR {s.overall ?? "—"} · {new Date(s.createdAt).toLocaleDateString("pt-BR")}</p>
                    {s.status === "rejected" && s.rejectionReason && (
                      <p className="text-xs text-red-400 mt-0.5">Motivo: {s.rejectionReason}</p>
                    )}
                  </div>
                </div>
                <StatusBadge status={s.status} />
              </div>
            )
          ))}
        </div>
      ) : (
        /* ── New suggestion flow ───────────────────────────────────────────── */
        <div className="space-y-6">

          {/* Step 0: Image upload */}
          {flowStep === "image" && (
            <section className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center flex-shrink-0">
                  <Upload className="w-4 h-4 text-green-400" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-white">Tirou um print da carta?</h2>
                  <p className="text-xs text-gray-500">A IA reconhece todos os atributos e preenche o formulário automaticamente.</p>
                </div>
              </div>
              <ImageUploadStep onAnalyzed={handleAIResult} onSkip={() => setFlowStep("form")} />
            </section>
          )}

          {/* Step 0.5: Confirmation — verify AI-detected player before proceeding */}
          {flowStep === "confirm" && aiResult && (
            <section className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
              {/* Header */}
              <div className="px-5 py-4 border-b border-gray-800 flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center flex-shrink-0">
                  <CheckCircle2 className="w-4 h-4 text-green-400" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-white">Carta reconhecida — confirme o jogador</h2>
                  <p className="text-xs text-gray-500">Verifique se a IA identificou corretamente antes de prosseguir.</p>
                </div>
              </div>

              <div className="p-5 flex flex-col sm:flex-row gap-5">
                {/* Card image thumbnail */}
                {aiPreviewUrl && (
                  <img src={aiPreviewUrl} alt="Print da carta"
                    className="w-full sm:w-36 h-44 object-cover rounded-xl border border-gray-700 flex-shrink-0 self-start" />
                )}

                <div className="flex-1 space-y-4">
                  {/* AI-detected info */}
                  <div className="space-y-2">
                    <p className="text-xs text-gray-500 uppercase tracking-widest">Jogador identificado pela IA</p>
                    <p className="text-2xl font-bold text-white">{aiResult.playerName ?? "—"}</p>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {aiResult.position && (
                        <span className="px-2 py-0.5 rounded-full bg-gray-800 border border-gray-700 text-gray-300 font-mono">
                          {aiResult.position}
                        </span>
                      )}
                      {aiResult.club && (
                        <span className="px-2 py-0.5 rounded-full bg-gray-800 border border-gray-700 text-gray-300">
                          {aiResult.club}
                        </span>
                      )}
                      {aiResult.variant && (
                        <span className="px-2 py-0.5 rounded-full border font-medium"
                          style={{
                            borderColor: `${VARIANT_COLORS[aiResult.variant] ?? "#6b7280"}50`,
                            color: VARIANT_COLORS[aiResult.variant] ?? "#6b7280",
                            backgroundColor: `${VARIANT_COLORS[aiResult.variant] ?? "#6b7280"}15`,
                          }}>
                          {aiResult.variant}
                        </span>
                      )}
                      {aiResult.overall && (
                        <span className="px-2 py-0.5 rounded-full bg-gray-800 border border-gray-700 text-gray-300 font-mono">
                          OVR {aiResult.overall}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* DB match status */}
                  <div className={`rounded-xl px-4 py-3 border text-sm ${
                    autoMatchedPlayer
                      ? "bg-green-500/8 border-green-500/30"
                      : "bg-yellow-500/8 border-yellow-500/30"
                  }`}>
                    {autoMatchedPlayer ? (
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-green-400 mt-0.5 flex-shrink-0" />
                        <div>
                          <p className="text-green-300 font-semibold">Encontrado no banco de dados</p>
                          <p className="text-gray-400 text-xs mt-0.5">
                            {autoMatchedPlayer.name} · {autoMatchedPlayer.club}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-yellow-400 mt-0.5 flex-shrink-0" />
                        <div>
                          <p className="text-yellow-300 font-semibold">Jogador novo — não está no banco</p>
                          <p className="text-gray-400 text-xs mt-0.5">
                            Será criado automaticamente com o nome "{aiResult.playerName}" como novo registro.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Action buttons */}
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <button type="button"
                      onClick={() => {
                        if (autoMatchedPlayer) setSelectedPlayer(autoMatchedPlayer);
                        setFlowStep("form");
                      }}
                      className="flex-1 py-2.5 rounded-xl font-bold text-sm bg-green-500 hover:bg-green-400 text-black transition-colors">
                      ✓ Confirmar e preencher formulário
                    </button>
                    <button type="button"
                      onClick={() => {
                        setSelectedPlayer(null);
                        setSearch(aiResult.playerName ?? "");
                        setFlowStep("form");
                      }}
                      className="flex-1 py-2.5 rounded-xl font-semibold text-sm border border-gray-700 text-gray-300 hover:border-gray-500 hover:text-white transition-colors">
                      ✎ Corrigir jogador manualmente
                    </button>
                  </div>
                  <button type="button" onClick={resetForm}
                    className="text-xs text-gray-600 hover:text-gray-400 transition-colors">
                    ← Voltar e enviar outro print
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Form */}
          {flowStep === "form" && (
            <form onSubmit={handleSubmit} noValidate className="space-y-5">

              {/* AI banner */}
              {aiResult && <AIBanner result={aiResult} previewUrl={aiPreviewUrl} onClear={resetForm} />}

              {/* Back to image step */}
              {!aiResult && (
                <button type="button" onClick={() => setFlowStep("image")}
                  className="flex items-center gap-2 text-xs text-gray-500 hover:text-gray-300 transition-colors">
                  <Upload className="w-3.5 h-3.5" /> Usar print para preencher automaticamente
                </button>
              )}

              {/* Step 1: Player */}
              <section className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-4">
                <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-widest flex items-center gap-2">
                  1. Jogador
                  {aiResult?.playerName && !selectedPlayer && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 bg-green-500/15 text-green-400 rounded-full border border-green-500/20">
                      IA: {aiResult.playerName}
                    </span>
                  )}
                </h2>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                  <input
                    value={selectedPlayer ? selectedPlayer.name : search}
                    onChange={e => { setSearch(e.target.value); setSelectedPlayer(null); }}
                    placeholder="Buscar jogador…"
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg pl-9 pr-4 py-2.5 text-sm text-white focus:border-green-500 focus:outline-none"
                  />
                </div>
                {selectedPlayer && (
                  <div className="flex items-center gap-2 px-3 py-2 bg-green-500/10 border border-green-500/30 rounded-lg">
                    <span className="w-2 h-2 rounded-full bg-green-400" />
                    <span className="text-green-300 text-sm font-medium">{selectedPlayer.name}</span>
                    <span className="text-gray-500 text-xs">· {selectedPlayer.club}</span>
                    <button type="button" onClick={() => { setSelectedPlayer(null); setSearch(""); }}
                      className="ml-auto text-gray-600 hover:text-gray-400 text-sm">×</button>
                  </div>
                )}
                {!selectedPlayer && search && searchResults?.players && searchResults.players.length > 0 && (
                  <div className="border border-gray-700 rounded-xl overflow-hidden">
                    {searchResults.players.map(p => (
                      <button key={p.id} type="button"
                        onClick={() => { setSelectedPlayer({ id: p.id, name: p.name, club: p.club }); setSearch(""); }}
                        className="w-full text-left px-4 py-2.5 text-sm flex items-center justify-between hover:bg-gray-800 border-b border-gray-800 last:border-b-0 transition-colors">
                        <div>
                          <span className="text-white font-medium">{p.name}</span>
                          <span className="text-gray-500 ml-2 text-xs">{p.club}</span>
                        </div>
                        <span className="text-xs font-mono text-gray-400">{p.position}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Step 2: Variant */}
              <section className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-4">
                <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-widest">2. Tipo de Carta</h2>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTION_VARIANTS.map(v => (
                    <button key={v} type="button" onClick={() => setVariant(v)}
                      className="px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors"
                      style={variant === v
                        ? { borderColor: VARIANT_COLORS[v], backgroundColor: `${VARIANT_COLORS[v]}20`, color: VARIANT_COLORS[v] }
                        : { borderColor: "#374151", color: "#6b7280" }}>
                      {v}
                      {aiResult?.variant === v && <span className="ml-1.5 text-[9px] align-top opacity-60">IA</span>}
                    </button>
                  ))}
                </div>
              </section>

              {/* Step 3: Aggregate stats */}
              <section className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-5"
                style={{ borderColor: `${accentColor}30` }}>
                <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-widest flex items-center gap-2">
                  3. Atributos Gerais
                  {aiResult && aiAggrFields.size > 0 && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 bg-green-500/15 text-green-400 rounded-full border border-green-500/20">
                      ✦ Preenchido pela IA
                    </span>
                  )}
                </h2>
                <div>
                  <p className="text-xs text-gray-500 mb-3">Os 6 valores de barra resumo + Overall (como aparecem no card)</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {STAT_FIELDS.map(f => (
                      <NumInput key={f} label={STAT_LABELS[f]} value={stats[f]}
                        onChange={v => setStats(p => ({ ...p, [f]: v }))}
                        highlight={aiAggrFields.has(f)} />
                    ))}
                  </div>
                </div>
              </section>

              {/* Step 4: Individual detailed stats */}
              <DetailedStatsSection
                attacking={attacking} athletic={athletic} defensive={defensive} pdi={pdi}
                onChangeAttacking={(f, v) => setAttacking(p => ({ ...p, [f]: v }))}
                onChangeAthletic={(f, v) => setAthletic(p => ({ ...p, [f]: v }))}
                onChangeDefensive={(f, v) => setDefensive(p => ({ ...p, [f]: v }))}
                onChangePdi={(f, v) => setPdi(p => ({ ...p, [f]: v }))}
                aiHighlight={aiDetailedFields}
              />

              {/* Step 5: Skills */}
              <section className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-5">
                <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-widest flex items-center gap-2">
                  5. Habilidades
                  {aiResult && skills.length > 0 && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 bg-green-500/15 text-green-400 rounded-full border border-green-500/20">✦ IA</span>
                  )}
                </h2>
                <SkillsInput value={skills} onChange={setSkills} />
              </section>

              <button type="submit" disabled={submitting || (!selectedPlayer && !aiResult?.playerName)}
                className="w-full py-3 rounded-xl font-bold text-sm transition-colors disabled:opacity-40"
                style={{ backgroundColor: accentColor, color: "#000" }}>
                {submitting ? "Enviando…" : "Enviar Sugestão para Aprovação"}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

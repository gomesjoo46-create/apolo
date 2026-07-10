import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/context/AuthContext";
import { LoginModal } from "@/components/auth/LoginModal";
import { useGetPlayers, getGetPlayersQueryKey } from "@workspace/api-client-react";
import { useDebounce } from "@/hooks/use-debounce";
import { Search } from "lucide-react";
import { toast } from "sonner";

const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;

const SUGGESTION_VARIANTS = [
  "Destaque", "Big Time", "Show Time", "Épico", "Lenda", "Contrato Selecionado",
] as const;

const GROWTH_TYPES = ["Explosivo", "Equilibrado", "Fixo"] as const;

const VARIANT_COLORS: Record<string, string> = {
  "Destaque":            "#3b82f6",
  "Big Time":            "#a855f7",
  "Show Time":           "#06b6d4",
  "Épico":               "#f59e0b",
  "Lenda":               "#ef4444",
  "Contrato Selecionado":"#22c55e",
};

const STAT_FIELDS = ["overall","pace","shooting","passing","dribbling","defending","physical"] as const;
type StatField = typeof STAT_FIELDS[number];
const STAT_LABELS: Record<StatField, string> = {
  overall: "Overall",
  pace: "Ritmo (PAC)",
  shooting: "Finalização (SHO)",
  passing: "Passe (PAS)",
  dribbling: "Drible (DRI)",
  defending: "Defesa (DEF)",
  physical: "Físico (PHY)",
};

type MySubmission = {
  id: number;
  variant: string;
  overall: number | null;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
  playerName: string;
  playerClub: string;
};

// ── Number input ──────────────────────────────────────────────────────────
function NumInput({ label, name, value, onChange, required }: {
  label: string; name: StatField; value: string;
  onChange: (n: StatField, v: string) => void; required?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-gray-400 uppercase tracking-wide">
        {label}{required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      <input
        type="number" min={1} max={99} value={value} required={required}
        onChange={e => onChange(name, e.target.value)} placeholder="—"
        className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:border-green-500 focus:outline-none"
      />
    </div>
  );
}

// ── Skills tag input ──────────────────────────────────────────────────────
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
          value={draft}
          onChange={e => setDraft(e.target.value)}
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
            <span key={skill}
              className="flex items-center gap-1 px-2 py-1 bg-gray-800 rounded-md text-xs text-gray-300">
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

// ── Status badge ──────────────────────────────────────────────────────────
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

// ── Main page ─────────────────────────────────────────────────────────────
export default function SugerirCarta() {
  const { isAuthenticated, isLoading: authLoading, token } = useAuth();
  const [showLogin, setShowLogin] = useState(false);

  // Player search
  const [search, setSearch] = useState("");
  const [selectedPlayer, setSelectedPlayer] = useState<{ id: number; name: string; club: string } | null>(null);
  const debouncedSearch = useDebounce(search, 300);
  const { data: searchResults } = useGetPlayers(
    { search: debouncedSearch || undefined, limit: 8 },
    { query: { queryKey: getGetPlayersQueryKey({ search: debouncedSearch || undefined, limit: 8 }), enabled: !!debouncedSearch } }
  );

  // Form state
  const [variant, setVariant] = useState<string>("Destaque");
  const [stats, setStats] = useState<Record<StatField, string>>(
    Object.fromEntries(STAT_FIELDS.map(f => [f, ""])) as Record<StatField, string>
  );
  const [maxStats, setMaxStats] = useState<Record<StatField, string>>(
    Object.fromEntries(STAT_FIELDS.map(f => [f, ""])) as Record<StatField, string>
  );
  const [growthType, setGrowthType] = useState<string>("");
  const [skills, setSkills] = useState<string[]>([]);
  const [screenshotUrl, setScreenshotUrl] = useState("");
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlayer) { toast.error("Selecione um jogador"); return; }
    if (!stats.overall) { toast.error("Overall é obrigatório"); return; }
    setSubmitting(true);
    try {
      const body: Record<string, unknown> = {
        playerId: selectedPlayer.id,
        variant,
        growthType: growthType || null,
        skills,
        screenshotUrl: screenshotUrl || null,
      };
      for (const f of STAT_FIELDS) {
        if (stats[f]) body[f] = Number(stats[f]);
        const max = maxStats[f];
        if (max) body[`max${f.charAt(0).toUpperCase()}${f.slice(1)}`] = Number(max);
      }
      const r = await fetch(api("/suggestions"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const d = await r.json() as { id?: number; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Erro ao enviar");
      toast.success("Sugestão enviada! Aguarde aprovação do admin.");
      // Reset form
      setSelectedPlayer(null); setSearch("");
      setStats(Object.fromEntries(STAT_FIELDS.map(f => [f, ""])) as Record<StatField, string>);
      setMaxStats(Object.fromEntries(STAT_FIELDS.map(f => [f, ""])) as Record<StatField, string>);
      setGrowthType(""); setSkills([]); setScreenshotUrl(""); setVariant("Destaque");
      void loadMySubmissions();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar sugestão");
    } finally {
      setSubmitting(false);
    }
  }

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
        {showLogin && (
          <LoginModal onClose={() => setShowLogin(false)} onSuccess={() => setShowLogin(false)} />
        )}
      </div>
    );
  }

  const accentColor = VARIANT_COLORS[variant] ?? "#6b7280";

  return (
    <div className="p-6 max-w-5xl mx-auto w-full">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Sugerir Carta</h1>
          <p className="text-gray-400 text-sm mt-0.5">Preencha os dados do card como aparece no eFootball. Sua sugestão será revisada antes de publicar.</p>
        </div>
        <div className="flex items-center gap-3">
          <button onClick={() => setMyTab(false)}
            className={`text-sm px-3 py-1.5 rounded-lg transition-colors ${!myTab ? "bg-green-500/20 text-green-400 font-medium" : "text-gray-500 hover:text-gray-300"}`}>
            Nova Sugestão
          </button>
          <button onClick={() => setMyTab(true)}
            className={`text-sm px-3 py-1.5 rounded-lg transition-colors ${myTab ? "bg-green-500/20 text-green-400 font-medium" : "text-gray-500 hover:text-gray-300"}`}>
            Minhas Sugestões {mySubmissions.length > 0 && `(${mySubmissions.length})`}
          </button>
        </div>
      </div>

      {/* ── My Submissions tab ────────────────────────────────────────── */}
      {myTab ? (
        <div className="space-y-3">
          {mySubmissions.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              <p>Você ainda não enviou nenhuma sugestão.</p>
            </div>
          ) : mySubmissions.map(s => (
            <div key={s.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                  style={{ backgroundColor: VARIANT_COLORS[s.variant] ?? "#6b7280" }} />
                <div>
                  <p className="text-white font-medium">{s.playerName} <span className="text-gray-500 text-sm">· {s.playerClub}</span></p>
                  <p className="text-xs text-gray-500">{s.variant} · OVR {s.overall ?? "—"} · {new Date(s.createdAt).toLocaleDateString("pt-BR")}</p>
                  {s.status === "rejected" && s.rejectionReason && (
                    <p className="text-xs text-red-400 mt-0.5">Motivo: {s.rejectionReason}</p>
                  )}
                </div>
              </div>
              <StatusBadge status={s.status} />
            </div>
          ))}
        </div>
      ) : (
        /* ── Submission form ──────────────────────────────────────────── */
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Step 1: Player */}
          <section className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-widest">1. Jogador</h2>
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
                </button>
              ))}
            </div>
          </section>

          {/* Step 3: Stats */}
          <section className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-5"
            style={{ borderColor: `${accentColor}30` }}>
            <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-widest">3. Atributos da Carta</h2>
            <div>
              <p className="text-xs text-gray-500 mb-3">Valores atuais da carta (como aparece no jogo)</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {STAT_FIELDS.map(f => (
                  <NumInput key={f} label={STAT_LABELS[f]} name={f} value={stats[f]}
                    onChange={(n, v) => setStats(p => ({ ...p, [n]: v }))}
                    required={f === "overall"} />
                ))}
              </div>
            </div>
          </section>

          {/* Step 4: Growth */}
          <section className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-5">
            <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-widest">4. Tipo de Crescimento e Teto</h2>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setGrowthType("")}
                className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${!growthType ? "border-green-500/60 bg-green-500/10 text-green-400" : "border-gray-700 text-gray-500"}`}>
                Não informado
              </button>
              {GROWTH_TYPES.map(g => (
                <button key={g} type="button" onClick={() => setGrowthType(g)}
                  className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${growthType === g ? "border-blue-500/60 bg-blue-500/10 text-blue-400" : "border-gray-700 text-gray-500"}`}>
                  {g}
                </button>
              ))}
            </div>
            <div>
              <p className="text-xs text-gray-500 mb-3">Teto máximo de cada atributo (opcional)</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(["pace","shooting","passing","dribbling","defending","physical"] as const).map(f => (
                  <NumInput key={f} label={`Teto ${STAT_LABELS[f].split(" ")[0]}`} name={f}
                    value={maxStats[f]}
                    onChange={(n, v) => setMaxStats(p => ({ ...p, [n]: v }))} />
                ))}
              </div>
            </div>
          </section>

          {/* Step 5: Skills + Screenshot */}
          <section className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-5">
            <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-widest">5. Habilidades e Comprovação</h2>
            <SkillsInput value={skills} onChange={setSkills} />
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wide block mb-1.5">URL do Print (opcional)</label>
              <input
                type="url"
                value={screenshotUrl}
                onChange={e => setScreenshotUrl(e.target.value)}
                placeholder="https://…"
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white focus:border-green-500 focus:outline-none"
              />
              <p className="text-xs text-gray-600 mt-1">Cole o link de um print do jogo como comprovação.</p>
            </div>
          </section>

          <button
            type="submit"
            disabled={submitting || !selectedPlayer}
            className="w-full py-3 rounded-xl font-bold text-sm transition-colors disabled:opacity-40"
            style={{ backgroundColor: accentColor, color: "#000" }}>
            {submitting ? "Enviando…" : "Enviar Sugestão para Aprovação"}
          </button>
        </form>
      )}
    </div>
  );
}

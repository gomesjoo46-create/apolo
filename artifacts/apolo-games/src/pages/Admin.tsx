import React, { useState, useEffect, useCallback, useRef } from "react";

const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;
const STORAGE_KEY = "apolo_admin_key";

function getStoredKey(): string { return localStorage.getItem(STORAGE_KEY) ?? ""; }
function setStoredKey(k: string): void { localStorage.setItem(STORAGE_KEY, k); }

// key pode ser a ADMIN_KEY master ou um token JWT de usuário admin (prefixo "jwt:")
function adminFetch(path: string, key: string, init?: RequestInit) {
  const authHeaders: Record<string, string> = key.startsWith("jwt:")
    ? { Authorization: `Bearer ${key.slice(4)}` }
    : { "X-Admin-Key": key };
  return fetch(api(path), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers as Record<string, string> ?? {}),
      ...authHeaders,
    },
  });
}

// ────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────
type CardVariant = "Base" | "Destaque" | "Big Time" | "Épico" | "Lenda";
const VARIANTS: CardVariant[] = ["Base", "Destaque", "Big Time", "Épico", "Lenda"];
const VARIANT_COLORS: Record<CardVariant, string> = {
  Base: "#6b7280", Destaque: "#3b82f6", "Big Time": "#a855f7", Épico: "#f59e0b", Lenda: "#ef4444",
};

interface Club { id: number; name: string }
interface League { id: number; name: string }
interface AdminPlayer {
  id: number; name: string; club: string; position: string;
  nationality: string | null; age: number | null; jerseyNumber: number | null;
  externalId: string | null; syncedAt: string | null; cardCount: number;
  hasReferenceImage?: boolean;
}

// Comprime imagem para JPEG ≤400px de largura, qualidade 80% — base64 sem prefixo
async function compressImageToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const MAX_W = 500;
      const scale = Math.min(1, MAX_W / img.width);
      const canvas = document.createElement("canvas");
      canvas.width  = Math.round(img.width  * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) { reject(new Error("canvas ctx")); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
      resolve(dataUrl.replace(/^data:image\/jpeg;base64,/, ""));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("load error")); };
    img.src = url;
  });
}
interface PlayerCard {
  id: number; playerId: number; variant: string;
  overall: number | null; pace: number | null; shooting: number | null;
  passing: number | null; dribbling: number | null; defending: number | null;
  physical: number | null; playingStyle: string | null;
}

const STAT_FIELDS = ["overall", "pace", "shooting", "passing", "dribbling", "defending", "physical"] as const;
type StatField = typeof STAT_FIELDS[number];
const STAT_LABELS: Record<StatField, string> = {
  overall: "Overall", pace: "Ritmo", shooting: "Chute", passing: "Passe",
  dribbling: "Drible", defending: "Defesa", physical: "Físico",
};

// ────────────────────────────────────────────────────────────
// Auth screen
// ────────────────────────────────────────────────────────────
function AuthScreen({ onAuth }: { onAuth: (key: string) => void }) {
  const [mode, setMode] = useState<"login" | "key">("login");
  const [value, setValue] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  async function handleKeySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!value.trim()) return;
    setChecking(true); setError("");
    try {
      const r = await adminFetch("/admin/stats", value.trim());
      if (r.ok) {
        setStoredKey(value.trim());
        onAuth(value.trim());
      } else {
        setError("Chave inválida. Verifique a variável de ambiente ADMIN_KEY no servidor.");
      }
    } catch {
      setError("Erro de conexão com o servidor.");
    } finally {
      setChecking(false);
    }
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setChecking(true); setError("");
    try {
      const r = await fetch(api("/auth/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const d = await r.json() as { token?: string; user?: { role?: string }; error?: string };
      if (!r.ok || !d.token) {
        setError(d.error ?? "Credenciais inválidas.");
        return;
      }
      if (d.user?.role !== "admin") {
        setError("Esta conta não tem permissão de administrador.");
        return;
      }
      const stored = `jwt:${d.token}`;
      setStoredKey(stored);
      onAuth(stored);
    } catch {
      setError("Erro de conexão com o servidor.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="w-12 h-12 bg-green-500/20 rounded-xl flex items-center justify-center mx-auto mb-4">
            <span className="text-green-400 text-2xl">⚙</span>
          </div>
          <h1 className="text-xl font-bold text-white">APOLO GAMES — Admin</h1>
          <p className="text-sm text-gray-500 mt-1">Área restrita</p>
        </div>

        <div className="flex mb-5 bg-gray-900 border border-gray-800 rounded-lg p-1">
          <button type="button" onClick={() => { setMode("login"); setError(""); }}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${mode === "login" ? "bg-green-500 text-black" : "text-gray-400"}`}>
            Conta de Admin
          </button>
          <button type="button" onClick={() => { setMode("key"); setError(""); }}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${mode === "key" ? "bg-green-500 text-black" : "text-gray-400"}`}>
            Chave Master
          </button>
        </div>

        {mode === "login" ? (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wide block mb-1.5">Usuário</label>
              <input
                type="text" value={username} onChange={e => setUsername(e.target.value)}
                placeholder="Seu usuário"
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:border-green-500 focus:outline-none"
                autoFocus
              />
            </div>
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wide block mb-1.5">Senha</label>
              <input
                type="password" value={password} onChange={e => setPassword(e.target.value)}
                placeholder="Sua senha"
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:border-green-500 focus:outline-none"
              />
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <button
              type="submit"
              disabled={checking || !username.trim() || !password}
              className="w-full py-2.5 bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black text-sm font-bold rounded-lg transition-colors"
            >
              {checking ? "Verificando…" : "Entrar"}
            </button>
            <p className="text-center text-xs text-gray-600">
              Só contas promovidas a administrador conseguem entrar aqui.
            </p>
          </form>
        ) : (
          <form onSubmit={handleKeySubmit} className="space-y-4">
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wide block mb-1.5">Chave de Admin</label>
              <input
                type="password"
                value={value}
                onChange={e => setValue(e.target.value)}
                placeholder="Cole a ADMIN_KEY aqui"
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:border-green-500 focus:outline-none"
                autoFocus
              />
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <button
              type="submit"
              disabled={checking || !value.trim()}
              className="w-full py-2.5 bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black text-sm font-bold rounded-lg transition-colors"
            >
              {checking ? "Verificando…" : "Entrar"}
            </button>
            <p className="text-center text-xs text-gray-600">
              A chave é a variável de ambiente <span className="font-mono">ADMIN_KEY</span> do servidor.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Stat input
// ────────────────────────────────────────────────────────────
function StatInput({ label, name, value, onChange }: {
  label: string; name: StatField; value: string; onChange: (n: StatField, v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-gray-400 uppercase tracking-wide">{label}</label>
      <input
        type="number" min={1} max={99} value={value}
        onChange={e => onChange(name, e.target.value)}
        placeholder="—"
        className="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-sm text-white focus:border-green-500 focus:outline-none"
      />
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Sync panel
// ────────────────────────────────────────────────────────────
function SyncPanel({ adminKey, onSynced }: { adminKey: string; onSynced: () => void }) {
  const [meta, setMeta] = useState<{ priorityClubs: Club[]; leagues: League[] } | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const syncingRef = useRef(syncing);
  syncingRef.current = syncing;

  useEffect(() => {
    adminFetch("/admin/meta", adminKey).then(r => r.json()).then(setMeta);
  }, [adminKey]);

  const addLog = (msg: string) => setLog(p => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...p].slice(0, 60));

  async function syncTeam(teamId: number, teamName: string) {
    setSyncing(teamName);
    try {
      const r = await adminFetch("/admin/sync/squad", adminKey, {
        method: "POST",
        body: JSON.stringify({ teamId, teamName }),
      });
      const d = await r.json() as { upserted?: number; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Sync failed");
      addLog(`✓ ${teamName}: ${d.upserted} jogadores sincronizados`);
      onSynced();
    } catch (e: unknown) {
      addLog(`✗ ${teamName}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSyncing(null);
    }
  }

  async function syncLeague(leagueId: number, leagueName: string) {
    setSyncing(leagueName);
    addLog(`Buscando equipes da ${leagueName}…`);
    try {
      const r = await adminFetch("/admin/sync/league-teams", adminKey, {
        method: "POST",
        body: JSON.stringify({ leagueId }),
      });
      const d = await r.json() as { teams?: Club[]; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Failed to fetch teams");
      const teams: Club[] = d.teams ?? [];
      addLog(`${leagueName}: ${teams.length} equipes encontradas — sincronizando…`);

      for (const team of teams) {
        if (!syncingRef.current) break;
        const r2 = await adminFetch("/admin/sync/squad", adminKey, {
          method: "POST",
          body: JSON.stringify({ teamId: team.id, teamName: team.name }),
        });
        const d2 = await r2.json() as { upserted?: number; error?: string };
        if (r2.ok) addLog(`  ✓ ${team.name}: ${d2.upserted} jogadores`);
        else addLog(`  ✗ ${team.name}: ${d2.error ?? "erro"}`);
        // API-Football free plan: 10 req/min. 6.5 s between calls ≈ 9 teams/min (safe).
        await new Promise(res => setTimeout(res, 6500));
      }

      addLog(`✓ Liga ${leagueName} completa`);
      onSynced();
    } catch (e: unknown) {
      addLog(`✗ ${leagueName}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSyncing(null);
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-400">
        Sincroniza nome, clube, posição, número e idade diretamente da API-Football.
        Os atributos de carta (overall, ritmo, etc.) são adicionados manualmente na aba <strong className="text-white">Jogadores &amp; Cartas</strong>.
      </p>

      <div>
        <h3 className="text-sm font-semibold text-green-400 uppercase tracking-widest mb-3">Clubes Licenciados Konami</h3>
        <div className="flex flex-wrap gap-2">
          {meta?.priorityClubs.map(c => (
            <button key={c.id} onClick={() => syncTeam(c.id, c.name)} disabled={!!syncing}
              className="px-3 py-1.5 rounded-lg text-sm font-medium border border-green-500/40 text-green-400 hover:bg-green-500/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
              {syncing === c.name ? "⟳ Sincronizando…" : c.name}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-blue-400 uppercase tracking-widest mb-2">Ligas — Sincronização Completa</h3>
        <p className="text-xs text-gray-500 mb-3">
          Cada liga usa 1 + (nº de times) chamadas API-Football (máx. 100/dia no free). Sincronize uma liga por dia.
        </p>
        <div className="flex flex-wrap gap-2">
          {meta?.leagues.map(l => (
            <button key={l.id} onClick={() => syncLeague(l.id, l.name)} disabled={!!syncing}
              className="px-3 py-1.5 rounded-lg text-sm font-medium border border-blue-500/40 text-blue-400 hover:bg-blue-500/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
              {syncing === l.name ? "⟳ Sincronizando…" : l.name}
            </button>
          ))}
        </div>
      </div>

      {syncing && (
        <button onClick={() => setSyncing(null)}
          className="text-xs text-red-400 hover:text-red-300 border border-red-500/30 px-3 py-1.5 rounded-lg">
          ✕ Cancelar sincronização
        </button>
      )}

      {log.length > 0 && (
        <div className="bg-gray-900 rounded-lg p-4 border border-gray-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-gray-400 uppercase tracking-wide">Log</span>
            <button onClick={() => setLog([])} className="text-xs text-gray-600 hover:text-gray-400">Limpar</button>
          </div>
          <div className="space-y-0.5 max-h-52 overflow-y-auto font-mono">
            {log.map((entry, i) => (
              <p key={i} className={`text-xs ${entry.includes("✗") ? "text-red-400" : entry.includes("✓") ? "text-green-400" : "text-gray-400"}`}>
                {entry}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Card form (add new variant)
// ────────────────────────────────────────────────────────────
// Estilos de jogo comuns no eFootball (sugestões para datalist)
const PLAYING_STYLE_SUGGESTIONS = [
  "Destruidor", "Primeiro Volante", "Meia Versátil", "Armador Criativo", "Clássico Número 10",
  "Ala Produtivo", "Extremo", "Centroavante", "Pivô", "Jogador de Infiltração", "Falso 9",
  "Lateral Ofensivo", "Lateral Defensivo", "Defensor", "Goleiro",
];

function CardForm({ adminKey, playerId, existingVariants, onSuccess, onCancel }: {
  adminKey: string; playerId: number; existingVariants: string[];
  onSuccess: () => void; onCancel: () => void;
}) {
  const available = VARIANTS.filter(v => !existingVariants.includes(v));
  const [variant, setVariant] = useState<CardVariant>(available[0] ?? "Base");
  const [stats, setStats] = useState<Record<StatField, string>>(
    Object.fromEntries(STAT_FIELDS.map(f => [f, ""])) as Record<StatField, string>
  );
  const [playingStyle, setPlayingStyle] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleStat = (name: StatField, v: string) => setStats(p => ({ ...p, [name]: v }));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setError("");
    try {
      const body: Record<string, unknown> = { playerId, variant };
      for (const f of STAT_FIELDS) if (stats[f] !== "") body[f] = Number(stats[f]);
      if (playingStyle.trim()) body.playingStyle = playingStyle.trim();
      const r = await adminFetch("/admin/player-cards", adminKey, {
        method: "POST", body: JSON.stringify(body),
      });
      const d = await r.json() as { error?: string };
      if (!r.ok) throw new Error(d.error ?? "Erro ao salvar");
      onSuccess();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erro desconhecido");
    } finally {
      setSaving(false);
    }
  }

  if (available.length === 0) {
    return (
      <div className="p-4 bg-yellow-900/20 border border-yellow-700/30 rounded-lg text-sm text-yellow-400">
        Este jogador já possui todas as variantes de carta.
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 p-4 bg-gray-900 rounded-xl border border-gray-800">
      <datalist id="playing-style-suggestions">
        {PLAYING_STYLE_SUGGESTIONS.map(s => <option key={s} value={s} />)}
      </datalist>
      <div className="flex items-center gap-3">
        <label className="text-xs text-gray-400 uppercase tracking-wide">Variante</label>
        <select value={variant} onChange={e => setVariant(e.target.value as CardVariant)}
          className="bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:border-green-500 focus:outline-none">
          {available.map(v => <option key={v} value={v}>{v}</option>)}
        </select>
        <span className="w-3 h-3 rounded-full" style={{ backgroundColor: VARIANT_COLORS[variant] }} />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {STAT_FIELDS.map(f => (
          <StatInput key={f} label={STAT_LABELS[f]} name={f} value={stats[f]} onChange={handleStat} />
        ))}
      </div>
      <div>
        <label className="block text-xs text-gray-400 mb-1.5 uppercase tracking-wide">Estilo de Jogo</label>
        <input
          list="playing-style-suggestions"
          value={playingStyle}
          onChange={e => setPlayingStyle(e.target.value)}
          placeholder="ex: Destruidor, Lateral Ofensivo…"
          className="w-full bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white placeholder-gray-600 focus:border-green-500 focus:outline-none"
        />
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2 pt-1">
        <button type="submit" disabled={saving}
          className="px-4 py-2 bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black text-sm font-bold rounded-lg transition-colors">
          {saving ? "Salvando…" : "Adicionar Carta"}
        </button>
        <button type="button" onClick={onCancel}
          className="px-4 py-2 border border-gray-700 text-gray-400 hover:text-white text-sm rounded-lg transition-colors">
          Cancelar
        </button>
      </div>
    </form>
  );
}

// ────────────────────────────────────────────────────────────
// Player cards modal
// ────────────────────────────────────────────────────────────
function PlayerCardsPanel({ adminKey, player, onClose, onChanged }: {
  adminKey: string; player: AdminPlayer; onClose: () => void; onChanged: () => void;
}) {
  const [cards, setCards] = useState<PlayerCard[]>([]);
  const [adding, setAdding] = useState(false);
  const [editingStyleCardId, setEditingStyleCardId] = useState<number | null>(null);
  const [editingStyleValue, setEditingStyleValue] = useState("");
  const [savingStyle, setSavingStyle] = useState(false);
  // ── Imagem de referência ───────────────────────────────────────────────────
  const [refImage, setRefImage]       = useState<string | null>(null); // base64 JPEG
  const [uploadingRef, setUploadingRef] = useState(false);
  const refInputRef = useRef<HTMLInputElement>(null);

  const loadCards = useCallback(async () => {
    const r = await adminFetch(`/admin/players/${player.id}/cards`, adminKey);
    const d = await r.json() as { cards?: PlayerCard[]; player?: { referenceImage?: string | null } };
    setCards(d.cards ?? []);
    setRefImage(d.player?.referenceImage ?? null);
  }, [player.id, adminKey]);

  async function uploadRefImage(file: File) {
    setUploadingRef(true);
    try {
      const b64 = await compressImageToBase64(file);
      await adminFetch(`/admin/players/${player.id}/reference-image`, adminKey, {
        method: "PUT",
        body: JSON.stringify({ imageBase64: b64 }),
      });
      setRefImage(b64);
      onChanged();
    } catch (e) {
      alert("Erro ao enviar imagem: " + String(e));
    } finally {
      setUploadingRef(false);
    }
  }

  async function deleteRefImage() {
    if (!confirm("Remover imagem de referência?")) return;
    await adminFetch(`/admin/players/${player.id}/reference-image`, adminKey, { method: "DELETE" });
    setRefImage(null);
    onChanged();
  }

  useEffect(() => { void loadCards(); }, [loadCards]);

  async function deleteCard(cardId: number, variantName: string) {
    if (!confirm(`Remover carta "${variantName}"?`)) return;
    await adminFetch(`/admin/player-cards/${cardId}`, adminKey, { method: "DELETE" });
    await loadCards();
    onChanged();
  }

  function startEditStyle(card: PlayerCard) {
    setEditingStyleCardId(card.id);
    setEditingStyleValue(card.playingStyle ?? "");
  }

  async function saveStyle(cardId: number) {
    setSavingStyle(true);
    try {
      await adminFetch(`/admin/player-cards/${cardId}`, adminKey, {
        method: "PUT",
        body: JSON.stringify({ playingStyle: editingStyleValue.trim() || null }),
      });
      await loadCards();
      setEditingStyleCardId(null);
    } finally {
      setSavingStyle(false);
    }
  }

  const existingVariants = cards.map(c => c.variant);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <datalist id="playing-style-suggestions-edit">
        {PLAYING_STYLE_SUGGESTIONS.map(s => <option key={s} value={s} />)}
      </datalist>
      <div className="w-full max-w-2xl bg-gray-950 border border-gray-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <div>
            <h2 className="text-lg font-bold text-white">{player.name}</h2>
            <p className="text-sm text-gray-400">{player.club} · {player.position}{player.jerseyNumber ? ` · #${player.jerseyNumber}` : ""}</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white text-2xl leading-none">×</button>
        </div>
        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* ── Foto de referência ────────────────────────────────── */}
          <div className="rounded-xl border border-gray-800 p-4 space-y-2">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">📷 Foto de Referência (para reconhecimento no print)</p>
            {refImage ? (
              <div className="flex items-center gap-4">
                <img
                  src={`data:image/jpeg;base64,${refImage}`}
                  alt="Referência"
                  className="w-20 h-20 object-cover rounded-lg border border-gray-700"
                />
                <div className="flex flex-col gap-2">
                  <button
                    onClick={() => refInputRef.current?.click()}
                    disabled={uploadingRef}
                    className="text-xs px-3 py-1.5 rounded border border-blue-500/50 text-blue-400 hover:bg-blue-500/10 disabled:opacity-50 transition-colors">
                    {uploadingRef ? "Enviando…" : "Atualizar foto"}
                  </button>
                  <button
                    onClick={deleteRefImage}
                    className="text-xs px-3 py-1.5 rounded border border-red-500/40 text-red-400 hover:bg-red-500/10 transition-colors">
                    Remover
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => refInputRef.current?.click()}
                disabled={uploadingRef}
                className="w-full py-3 border border-dashed border-blue-500/40 text-blue-400 hover:bg-blue-500/5 rounded-lg text-sm transition-colors disabled:opacity-50">
                {uploadingRef ? "Enviando…" : "＋ Adicionar foto de referência"}
              </button>
            )}
            <input
              ref={refInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) void uploadRefImage(f); e.target.value = ""; }}
            />
            <p className="text-xs text-gray-600">Capture uma screenshot do jogador no jogo e envie aqui. O app usará essa imagem para identificá-lo nos prints futuros.</p>
          </div>

          {cards.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-4">Nenhuma carta ainda. Adicione uma abaixo.</p>
          ) : (
            <div className="space-y-2">
              {cards.map(card => (
                <div key={card.id} className="rounded-lg border p-3 space-y-2"
                  style={{ borderColor: `${VARIANT_COLORS[card.variant as CardVariant]}40`, backgroundColor: `${VARIANT_COLORS[card.variant as CardVariant]}08` }}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="px-2 py-0.5 rounded text-xs font-bold"
                        style={{ color: VARIANT_COLORS[card.variant as CardVariant], backgroundColor: `${VARIANT_COLORS[card.variant as CardVariant]}20` }}>
                        {card.variant}
                      </span>
                      {card.overall != null && <span className="text-white font-bold text-sm">{card.overall}</span>}
                      <div className="flex gap-2 text-xs text-gray-500">
                        {(["pace","shooting","passing","dribbling","defending","physical"] as const).map(f =>
                          card[f] != null ? <span key={f}>{STAT_LABELS[f].slice(0,3)}:{card[f]}</span> : null
                        )}
                      </div>
                    </div>
                    <button onClick={() => deleteCard(card.id, card.variant)}
                      className="text-xs text-red-500 hover:text-red-300 px-2 py-1 flex-shrink-0">
                      Remover
                    </button>
                  </div>
                  {/* Estilo de jogo — exibição + edição inline */}
                  {editingStyleCardId === card.id ? (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        list="playing-style-suggestions-edit"
                        value={editingStyleValue}
                        onChange={e => setEditingStyleValue(e.target.value)}
                        placeholder="ex: Destruidor"
                        autoFocus
                        className="flex-1 bg-gray-800 border border-green-500/50 rounded px-2 py-1 text-xs text-white placeholder-gray-600 focus:outline-none"
                      />
                      <button onClick={() => saveStyle(card.id)} disabled={savingStyle}
                        className="text-xs bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black font-bold px-3 py-1 rounded transition-colors">
                        {savingStyle ? "…" : "Salvar"}
                      </button>
                      <button onClick={() => setEditingStyleCardId(null)}
                        className="text-xs text-gray-500 hover:text-gray-300 px-2 py-1">
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 pt-0.5">
                      <span className="text-xs text-gray-500">Estilo:</span>
                      {card.playingStyle ? (
                        <span className="text-xs text-green-400 font-medium">{card.playingStyle}</span>
                      ) : (
                        <span className="text-xs text-gray-600 italic">não definido</span>
                      )}
                      <button onClick={() => startEditStyle(card)}
                        className="text-xs text-gray-600 hover:text-gray-300 px-1 transition-colors">
                        ✎
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {adding ? (
            <CardForm
              adminKey={adminKey} playerId={player.id} existingVariants={existingVariants}
              onSuccess={() => { setAdding(false); void loadCards(); onChanged(); }}
              onCancel={() => setAdding(false)}
            />
          ) : (
            <button onClick={() => setAdding(true)}
              className="w-full py-2 border border-dashed border-green-500/40 text-green-400 hover:bg-green-500/5 rounded-lg text-sm transition-colors">
              + Adicionar Variante de Carta
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Suggestions panel
// ────────────────────────────────────────────────────────────
type SuggestionStatus = "pending" | "approved" | "rejected" | "all";

interface Suggestion {
  id: number; playerId: number; playerName: string; playerClub: string; playerPosition: string;
  variant: string; overall: number | null; pace: number | null; shooting: number | null;
  passing: number | null; dribbling: number | null; defending: number | null; physical: number | null;
  growthType: string | null; skills: string[]; screenshotUrl: string | null;
  status: string; rejectionReason: string | null; submittedByUsername: string | null; createdAt: string;
}

const SCOLOR: Record<string, string> = {
  pending: "#f59e0b", approved: "#22c55e", rejected: "#ef4444",
};

function SugestoesPanel({ adminKey }: { adminKey: string }) {
  const [filter, setFilter] = useState<SuggestionStatus>("pending");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await adminFetch(`/admin/suggestions?status=${filter}`, adminKey);
      const d = await r.json() as { suggestions?: Suggestion[] };
      setSuggestions(d.suggestions ?? []);
    } finally { setLoading(false); }
  }, [adminKey, filter]);

  useEffect(() => { void load(); }, [load]);

  async function approve(id: number) {
    setBusy(id);
    try {
      const r = await adminFetch(`/admin/suggestions/${id}/approve`, adminKey, { method: "PATCH" });
      if (!r.ok) { const d = await r.json() as { error?: string }; alert(d.error ?? "Erro"); return; }
      await load();
    } finally { setBusy(null); }
  }

  async function doReject() {
    if (!rejectingId) return;
    setBusy(rejectingId);
    try {
      await adminFetch(`/admin/suggestions/${rejectingId}/reject`, adminKey, {
        method: "PATCH",
        body: JSON.stringify({ reason: rejectReason || null }),
      });
      setRejectingId(null); setRejectReason(""); await load();
    } finally { setBusy(null); }
  }

  const STAT_MINI: Partial<Record<string, string>> = {
    pace: "PAC", shooting: "FIN", passing: "PAS", dribbling: "DRI", defending: "DEF", physical: "FIS",
  };

  return (
    <div className="space-y-4">
      {/* Filter tabs */}
      <div className="flex gap-1 bg-gray-900 p-1 rounded-xl w-fit">
        {(["pending", "approved", "rejected", "all"] as SuggestionStatus[]).map(s => (
          <button key={s} onClick={() => setFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-colors ${filter === s ? "bg-gray-700 text-white" : "text-gray-500 hover:text-gray-300"}`}>
            {s === "all" ? "Todas" : s === "pending" ? "Pendentes" : s === "approved" ? "Aprovadas" : "Rejeitadas"}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500">Carregando…</div>
      ) : suggestions.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          <p className="text-lg mb-1">Nenhuma sugestão</p>
          <p className="text-sm">
            {filter === "pending" ? "Nenhuma aguardando revisão." : "Sem registros para esse filtro."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {suggestions.map(s => (
            <div key={s.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <div className="flex items-start justify-between gap-4">
                {/* Left: player + variant info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{ backgroundColor: SCOLOR[s.status] ?? "#6b7280" }} />
                    <span className="font-semibold text-white">{s.playerName}</span>
                    <span className="text-gray-500 text-xs">· {s.playerClub} · {s.playerPosition}</span>
                    <span className="px-1.5 py-0.5 rounded text-xs font-bold"
                      style={{ color: VARIANT_COLORS[s.variant as CardVariant] ?? "#6b7280",
                                backgroundColor: `${VARIANT_COLORS[s.variant as CardVariant] ?? "#6b7280"}20` }}>
                      {s.variant}
                    </span>
                    {s.overall != null && <span className="font-mono font-bold text-white text-sm">OVR {s.overall}</span>}
                    {s.growthType && <span className="text-xs text-blue-400">{s.growthType}</span>}
                  </div>
                  <div className="flex gap-3 text-xs text-gray-500 mb-1">
                    {Object.entries(STAT_MINI).map(([k, lbl]) => {
                      const v = s[k as keyof Suggestion];
                      return v != null ? <span key={k}>{lbl}:{v}</span> : null;
                    })}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-gray-600">
                    {s.submittedByUsername && <span>por <span className="text-gray-400">{s.submittedByUsername}</span></span>}
                    <span>{new Date(s.createdAt).toLocaleDateString("pt-BR")}</span>
                    {s.screenshotUrl && (
                      <a href={s.screenshotUrl} target="_blank" rel="noopener noreferrer"
                        className="text-blue-500 hover:text-blue-300">Print ↗</a>
                    )}
                  </div>
                  {s.status === "rejected" && s.rejectionReason && (
                    <p className="text-xs text-red-400 mt-1">Motivo: {s.rejectionReason}</p>
                  )}
                  {/* Reject reason form */}
                  {rejectingId === s.id && (
                    <div className="mt-3 flex items-center gap-2">
                      <input
                        autoFocus value={rejectReason}
                        onChange={e => setRejectReason(e.target.value)}
                        placeholder="Motivo da rejeição (opcional)…"
                        className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:border-red-500 focus:outline-none"
                      />
                      <button onClick={() => void doReject()}
                        disabled={busy === s.id}
                        className="px-3 py-1.5 bg-red-500 hover:bg-red-400 disabled:opacity-50 text-black text-xs font-bold rounded-lg">
                        Confirmar
                      </button>
                      <button onClick={() => { setRejectingId(null); setRejectReason(""); }}
                        className="text-gray-500 hover:text-gray-300 text-xs px-2">
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>

                {/* Right: actions */}
                {s.status === "pending" && rejectingId !== s.id && (
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button onClick={() => void approve(s.id)} disabled={busy === s.id}
                      className="px-3 py-1.5 bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black text-xs font-bold rounded-lg transition-colors">
                      {busy === s.id ? "…" : "Aprovar"}
                    </button>
                    <button onClick={() => { setRejectingId(s.id); setRejectReason(""); }}
                      className="px-3 py-1.5 border border-red-500/50 text-red-400 hover:bg-red-500/10 text-xs font-bold rounded-lg transition-colors">
                      Rejeitar
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Manager suggestions panel
// ────────────────────────────────────────────────────────────
interface ManagerSuggestion {
  id: number; name: string; nationality: string | null; play_style: string | null;
  description: string | null; screenshot_url: string | null;
  submitted_by_username: string | null;
  status: string; rejection_reason: string | null; created_at: string;
}

function ManagerSugestoesPanel({ adminKey }: { adminKey: string }) {
  const [filter, setFilter] = useState("pending");
  const [suggestions, setSuggestions] = useState<ManagerSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await adminFetch(`/admin/manager-suggestions?status=${filter}`, adminKey);
      const d = await r.json() as { suggestions?: ManagerSuggestion[] };
      setSuggestions(d.suggestions ?? []);
    } finally { setLoading(false); }
  }, [adminKey, filter]);

  useEffect(() => { void load(); }, [load]);

  async function approve(id: number) {
    setBusy(id);
    try {
      const r = await adminFetch(`/admin/manager-suggestions/${id}/approve`, adminKey, { method: "PATCH" });
      if (!r.ok) { const d = await r.json() as { error?: string }; alert(d.error ?? "Erro"); return; }
      await load();
    } finally { setBusy(null); }
  }

  async function doReject() {
    if (!rejectingId) return;
    setBusy(rejectingId);
    try {
      await adminFetch(`/admin/manager-suggestions/${rejectingId}/reject`, adminKey, {
        method: "PATCH",
        body: JSON.stringify({ reason: rejectReason || null }),
      });
      setRejectingId(null); setRejectReason(""); await load();
    } finally { setBusy(null); }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-400">
        Sugestões de técnicos enviadas pela comunidade. Apenas aprovar os que foram verificados como reais no eFootball Mobile.
      </p>
      {/* Filter tabs */}
      <div className="flex gap-1 bg-gray-900 p-1 rounded-xl w-fit">
        {(["pending", "approved", "rejected"] as const).map(s => (
          <button key={s} onClick={() => setFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-colors ${filter === s ? "bg-gray-700 text-white" : "text-gray-500 hover:text-gray-300"}`}>
            {s === "pending" ? "Pendentes" : s === "approved" ? "Aprovadas" : "Rejeitadas"}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500">Carregando…</div>
      ) : suggestions.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          <p className="text-lg mb-1">Nenhuma sugestão</p>
          <p className="text-sm">{filter === "pending" ? "Nenhuma aguardando revisão." : "Sem registros para esse filtro."}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {suggestions.map(s => (
            <div key={s.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="font-semibold text-white">{s.name}</span>
                    {s.nationality && <span className="text-gray-500 text-xs">· {s.nationality}</span>}
                    {s.play_style && (
                      <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-blue-500/20 text-blue-400">
                        {s.play_style}
                      </span>
                    )}
                  </div>
                  {s.description && (
                    <p className="text-xs text-gray-400 mb-1 max-w-lg">{s.description}</p>
                  )}
                  <div className="flex items-center gap-3 text-xs text-gray-600">
                    {s.submitted_by_username && <span>por <span className="text-gray-400">{s.submitted_by_username}</span></span>}
                    <span>{new Date(s.created_at).toLocaleDateString("pt-BR")}</span>
                    {s.screenshot_url && (
                      <a href={s.screenshot_url} target="_blank" rel="noopener noreferrer"
                        className="text-blue-500 hover:text-blue-300">Print ↗</a>
                    )}
                  </div>
                  {s.status === "rejected" && s.rejection_reason && (
                    <p className="text-xs text-red-400 mt-1">Motivo: {s.rejection_reason}</p>
                  )}
                  {rejectingId === s.id && (
                    <div className="mt-3 flex items-center gap-2">
                      <input autoFocus value={rejectReason} onChange={e => setRejectReason(e.target.value)}
                        placeholder="Motivo da rejeição (opcional)…"
                        className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:border-red-500 focus:outline-none" />
                      <button onClick={() => void doReject()} disabled={busy === s.id}
                        className="px-3 py-1.5 bg-red-500 hover:bg-red-400 disabled:opacity-50 text-black text-xs font-bold rounded-lg">
                        Confirmar
                      </button>
                      <button onClick={() => { setRejectingId(null); setRejectReason(""); }}
                        className="text-gray-500 hover:text-gray-300 text-xs px-2">Cancelar</button>
                    </div>
                  )}
                </div>
                {s.status === "pending" && rejectingId !== s.id && (
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button onClick={() => void approve(s.id)} disabled={busy === s.id}
                      className="px-3 py-1.5 bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black text-xs font-bold rounded-lg transition-colors">
                      {busy === s.id ? "…" : "Aprovar"}
                    </button>
                    <button onClick={() => { setRejectingId(s.id); setRejectReason(""); }}
                      className="px-3 py-1.5 border border-red-500/50 text-red-400 hover:bg-red-500/10 text-xs font-bold rounded-lg transition-colors">
                      Rejeitar
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// pesdb.net scraper panel
// ────────────────────────────────────────────────────────────
interface PesdbStatus {
  phase: 0 | 1 | 2; running: boolean;
  pagesTotal: number; pagesDone: number;
  playersSeen: number; playersUpserted: number;
  cardsCreated: number; cardsUpdated: number;
  errors: number; lastError: string; statusMsg: string;
  startedAt: string; phase2Offset: number;
}

function PesdbPanel({ adminKey }: { adminKey: string }) {
  const [st, setSt] = useState<PesdbStatus | null>(null);
  const [fromPage, setFromPage] = useState("1");
  const [toPage, setToPage] = useState("");
  const [p2Limit, setP2Limit] = useState("100");
  const [p2Offset, setP2Offset] = useState("0");
  const [p2Result, setP2Result] = useState<{ processed: number; updated: number; errors: number; hasMore: boolean; nextOffset: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadStatus = useCallback(async () => {
    const r = await adminFetch("/admin/scrape-pesdb/status", adminKey);
    if (r.ok) setSt(await r.json() as PesdbStatus);
  }, [adminKey]);

  useEffect(() => { void loadStatus(); }, [loadStatus]);

  // Auto-poll while running
  useEffect(() => {
    if (st?.running) {
      pollRef.current = setInterval(() => { void loadStatus(); }, 2000);
    } else {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    }
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [st?.running, loadStatus]);

  async function startPhase1() {
    setBusy(true);
    const body: Record<string, number> = { fromPage: Number(fromPage) };
    if (toPage) body.toPage = Number(toPage);
    const r = await adminFetch("/admin/scrape-pesdb/start", adminKey, {
      method: "POST", body: JSON.stringify(body),
    });
    if (r.ok) setSt((await r.json() as { status: PesdbStatus }).status);
    setBusy(false);
    void loadStatus();
  }

  async function stopScrape() {
    await adminFetch("/admin/scrape-pesdb/stop", adminKey, { method: "POST" });
    void loadStatus();
  }

  async function runPhase2() {
    setBusy(true);
    setP2Result(null);
    const r = await adminFetch("/admin/scrape-pesdb/phase2", adminKey, {
      method: "POST",
      body: JSON.stringify({ limit: Number(p2Limit), offset: Number(p2Offset) }),
    });
    if (r.ok) {
      const d = await r.json() as typeof p2Result;
      setP2Result(d);
      if (d?.nextOffset) setP2Offset(String(d.nextOffset));
    }
    setBusy(false);
  }

  const pct = st && st.pagesTotal > 0 ? Math.round((st.pagesDone / st.pagesTotal) * 100) : 0;

  return (
    <div className="space-y-8">
      <p className="text-sm text-gray-400">
        Importa jogadores reais do <strong className="text-white">pesdb.net</strong> — posições corretas do eFootball, overalls reais e stats detalhadas.
        A Fase 1 roda em background (pode demorar). A Fase 2 processa lotes de jogadores para preencher pace/shooting/etc.
      </p>

      {/* Status card */}
      {st && (
        <div className="p-4 bg-gray-900 rounded-xl border border-gray-800 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Estado atual</h3>
            <span className={`px-2 py-0.5 text-xs rounded-full font-medium ${st.running ? "bg-green-500/20 text-green-400 animate-pulse" : "bg-gray-800 text-gray-400"}`}>
              {st.running ? `Fase ${st.phase} — rodando…` : st.phase === 0 ? "Parado" : `Fase ${st.phase} concluída`}
            </span>
          </div>

          {/* Progress bar */}
          {(st.running || st.pagesDone > 0) && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-gray-500">
                <span>Páginas: {st.pagesDone}/{st.pagesTotal}</span>
                <span>{pct}%</span>
              </div>
              <div className="w-full bg-gray-800 rounded-full h-2">
                <div className="bg-green-500 h-2 rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3 text-center">
            {[
              ["Jogadores vistos", st.playersSeen],
              ["Jogadores upsert", st.playersUpserted],
              ["Cartas criadas", st.cardsCreated],
              ["Cartas atualizadas", st.cardsUpdated],
              ["Erros", st.errors],
              ["Fase 2 offset", st.phase2Offset],
            ].map(([label, value]) => (
              <div key={String(label)} className="bg-gray-950 rounded-lg p-2">
                <p className="text-sm font-bold text-white">{Number(value).toLocaleString()}</p>
                <p className="text-xs text-gray-500">{label}</p>
              </div>
            ))}
          </div>

          {st.statusMsg && (
            <p className="text-xs text-yellow-400 font-mono truncate">⟳ {st.statusMsg}</p>
          )}
          {st.lastError && (
            <p className="text-xs text-red-400 font-mono truncate">⚠ Último erro real: {st.lastError}</p>
          )}

          {st.running && (
            <button onClick={stopScrape}
              className="text-xs text-red-400 border border-red-500/30 px-3 py-1.5 rounded-lg hover:bg-red-500/10 transition-colors">
              ✕ Parar scraping
            </button>
          )}
        </div>
      )}

      {/* Phase 1 */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-green-400 uppercase tracking-widest">Fase 1 — Listagem (nomes, posições, overalls)</h3>
        <p className="text-xs text-gray-500">
          Scrapa ~795 páginas do pesdb.net. Cada página tem 32 jogadores. Demora ~15 minutos no total.
          Você pode rodar em partes (ex: páginas 1–100, depois 101–200).
        </p>
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="text-xs text-gray-400 block mb-1">Página inicial</label>
            <input type="number" min={1} value={fromPage} onChange={e => setFromPage(e.target.value)}
              className="w-24 bg-gray-900 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:border-green-500 focus:outline-none" />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Página final (vazio = todas)</label>
            <input type="number" min={1} value={toPage} onChange={e => setToPage(e.target.value)}
              placeholder="795"
              className="w-24 bg-gray-900 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:border-green-500 focus:outline-none" />
          </div>
          <button
            onClick={startPhase1}
            disabled={busy || !!st?.running}
            className="px-4 py-2 bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black text-sm font-bold rounded-lg transition-colors">
            {st?.running && st.phase === 1 ? "⟳ Rodando…" : "▶ Iniciar Fase 1"}
          </button>
          <button onClick={loadStatus}
            className="px-3 py-2 border border-gray-700 text-gray-400 hover:text-white text-sm rounded-lg transition-colors">
            ↻ Atualizar status
          </button>
        </div>
      </div>

      {/* Phase 2 */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-blue-400 uppercase tracking-widest">Fase 2 — Stats detalhadas (pace, shooting, …)</h3>
        <p className="text-xs text-gray-500">
          Para cada jogador pesdb, busca a página individual e extrai os stats reais. Roda em lotes.
          O offset avança automaticamente a cada lote. Fase 2 só processa jogadores importados pela Fase 1.
        </p>
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="text-xs text-gray-400 block mb-1">Lote (limite)</label>
            <input type="number" min={10} max={200} value={p2Limit} onChange={e => setP2Limit(e.target.value)}
              className="w-24 bg-gray-900 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:border-green-500 focus:outline-none" />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Offset</label>
            <input type="number" min={0} value={p2Offset} onChange={e => setP2Offset(e.target.value)}
              className="w-24 bg-gray-900 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:border-green-500 focus:outline-none" />
          </div>
          <button
            onClick={runPhase2}
            disabled={busy || !!st?.running}
            className="px-4 py-2 bg-blue-500 hover:bg-blue-400 disabled:opacity-50 text-white text-sm font-bold rounded-lg transition-colors">
            {busy ? "⟳ Processando…" : "▶ Rodar Fase 2 (lote)"}
          </button>
        </div>
        {p2Result && (
          <div className="p-3 bg-gray-900 rounded-lg border border-gray-800 text-sm">
            <span className="text-green-400">✓</span>
            {" "}Lote concluído: <strong className="text-white">{p2Result.processed}</strong> processados,{" "}
            <strong className="text-white">{p2Result.updated}</strong> atualizados,{" "}
            <span className={p2Result.errors > 0 ? "text-red-400" : "text-gray-400"}>{p2Result.errors} erros</span>.{" "}
            {p2Result.hasMore
              ? <span className="text-yellow-400">Tem mais — próximo offset: {p2Result.nextOffset}</span>
              : <span className="text-green-400">Fase 2 completa!</span>}
          </div>
        )}
      </div>

      <div className="p-3 bg-yellow-900/20 border border-yellow-700/30 rounded-lg text-xs text-yellow-400">
        ⚠️ Use com moderação — pesdb.net é um site independente da comunidade. Não abuse de requisições.
        A Fase 1 já tem delay de 350ms entre páginas. Fase 2 tem 600ms entre jogadores.
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Analytics panel
// ────────────────────────────────────────────────────────────
interface AnalyticsData {
  today: number; week: number; total: number;
  todayIps: number; weekIps: number; totalIps: number;
  byPage: { route: string; views: number }[];
  daily: { day: string; sessions: number; unique_ips: number }[];
}
const PAGE_LABELS: Record<string, string> = {
  "/": "Início", "/catalogo": "Catálogo", "/jogadores": "Jogadores",
  "/gerentes": "Gerentes", "/analise": "Análise de Time", "/ficha": "Ficha",
  "/formacoes": "Formações", "/comparador": "Comparador", "/dicionario": "Dicionário",
  "/sugerir": "Sugerir Carta", "/feedback": "Feedback", "/configuracoes": "Configurações",
};
function AnalyticsPanel({ adminKey }: { adminKey: string }) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await adminFetch("/admin/analytics", adminKey);
      if (r.ok) { setData(await r.json() as AnalyticsData); setLastUpdated(new Date()); }
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => { void load(); }, [load]);

  // Auto-refresh a cada 60 segundos
  useEffect(() => {
    const t = setInterval(() => { void load(); }, 60_000);
    return () => clearInterval(t);
  }, [load]);

  if (loading && !data) return <div className="text-center py-12 text-gray-500">Carregando…</div>;
  if (!data)            return <div className="text-center py-12 text-gray-500">Erro ao carregar.</div>;

  const maxSessions = Math.max(...data.daily.map(d => Math.max(d.sessions, d.unique_ips ?? 0)), 1);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-white">Visitas ao App</h2>
        <div className="flex items-center gap-3">
          {lastUpdated && (
            <span className="text-xs text-gray-600">
              Atualizado {lastUpdated.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
          <button onClick={() => void load()} disabled={loading}
            className="text-xs px-3 py-1.5 rounded-lg border border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 disabled:opacity-40 transition-colors">
            {loading ? "⟳ Atualizando…" : "⟳ Atualizar"}
          </button>
        </div>
      </div>

      {/* Aparelhos únicos por IP (mais confiável) */}
      <div>
        <p className="text-xs text-gray-500 uppercase tracking-widest mb-2">Aparelhos únicos (por IP)</p>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Hoje",           value: data.todayIps, color: "text-green-400"  },
            { label: "Últimos 7 dias", value: data.weekIps,  color: "text-blue-400"   },
            { label: "Total geral",    value: data.totalIps, color: "text-purple-400" },
          ].map(s => (
            <div key={s.label} className="bg-gray-900 rounded-xl border border-gray-800 p-4 text-center">
              <p className={`text-3xl font-bold ${s.color}`}>{s.value.toLocaleString()}</p>
              <p className="text-xs text-gray-500 mt-1">{s.label}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-600 mt-1.5">Conta aparelhos pelo endereço de rede (IP). Mais próximo de "pessoas únicas".</p>
      </div>

      {/* Sessões (localStorage) */}
      <div>
        <p className="text-xs text-gray-500 uppercase tracking-widest mb-2">Sessões (navegador)</p>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Hoje",           value: data.today, color: "text-green-400/60"  },
            { label: "Últimos 7 dias", value: data.week,  color: "text-blue-400/60"   },
            { label: "Total geral",    value: data.total, color: "text-purple-400/60" },
          ].map(s => (
            <div key={s.label} className="bg-gray-900/50 rounded-xl border border-gray-800/50 p-4 text-center">
              <p className={`text-2xl font-bold ${s.color}`}>{s.value.toLocaleString()}</p>
              <p className="text-xs text-gray-600 mt-1">{s.label}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-600 mt-1.5">Conta sessões únicas salvas no navegador. Pode inflar se o mesmo aparelho abrir em dois apps (ex: WhatsApp + Chrome).</p>
      </div>

      {data.daily.length > 0 && (
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
          <h3 className="text-sm font-semibold text-gray-300 mb-4">Aparelhos por dia — últimos 7 dias</h3>
          <div className="space-y-2">
            {data.daily.map(d => {
              const val = d.unique_ips ?? d.sessions;
              return (
                <div key={d.day} className="flex items-center gap-3">
                  <span className="text-xs text-gray-500 w-24 flex-shrink-0 font-mono">
                    {new Date(d.day + "T12:00:00Z").toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "numeric" })}
                  </span>
                  <div className="flex-1 bg-gray-800 rounded-full h-2">
                    <div className="bg-green-500 h-2 rounded-full transition-all" style={{ width: `${(val / maxSessions) * 100}%` }} />
                  </div>
                  <span className="text-xs text-gray-400 w-6 text-right font-mono">{val}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {data.byPage.length > 0 && (
        <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h3 className="text-sm font-semibold text-gray-300">Páginas mais acessadas</h3>
          </div>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-gray-800/50">
              {data.byPage.map(p => (
                <tr key={p.route} className="hover:bg-gray-900/60 transition-colors">
                  <td className="px-4 py-2.5 text-gray-300">{PAGE_LABELS[p.route] ?? p.route}</td>
                  <td className="px-4 py-2.5 text-gray-600 font-mono text-xs">{p.route}</td>
                  <td className="px-4 py-2.5 text-right text-green-400 font-bold">{p.views}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// User Feedback panel
// ────────────────────────────────────────────────────────────
interface UserFeedbackItem { id: number; textContent: string; createdAt: string; }

function UserFeedbackPanel({ adminKey }: { adminKey: string }) {
  const [items, setItems] = useState<UserFeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    void (async () => {
      setLoading(true);
      const r = await adminFetch("/admin/feedback", adminKey);
      if (r.ok) { const d = await r.json() as { feedback?: UserFeedbackItem[] }; setItems(d.feedback ?? []); }
      setLoading(false);
    })();
  }, [adminKey]);

  if (loading) return <div className="text-center py-12 text-gray-500">Carregando…</div>;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-white">Feedback dos Usuários</h2>
        <span className="text-sm text-gray-500">{items.length} mensagem{items.length !== 1 ? "s" : ""}</span>
      </div>
      {items.length === 0 ? (
        <div className="text-center py-12 text-gray-500">Nenhum feedback ainda.</div>
      ) : (
        <div className="space-y-3">
          {items.map(item => (
            <div key={item.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-2">
              <p className="text-sm text-white leading-relaxed whitespace-pre-wrap">{item.textContent}</p>
              <p className="text-xs text-gray-600">{new Date(item.createdAt).toLocaleString("pt-BR")}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Users panel
// ────────────────────────────────────────────────────────────
function UsersPanel({ adminKey }: { adminKey: string }) {
  const [users, setUsers] = useState<{ id: number; username: string; role?: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [resetId, setResetId] = useState<number | null>(null);
  const [resetPwd, setResetPwd] = useState("");
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await adminFetch("/admin/users", adminKey);
    const d = await r.json() as { users: { id: number; username: string; role?: string }[] };
    setUsers(d.users ?? []);
    setLoading(false);
  }, [adminKey]);

  useEffect(() => { void load(); }, [load]);

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setSuccess(""); setCreating(true);
    try {
      const r = await adminFetch("/admin/users", adminKey, {
        method: "POST",
        body: JSON.stringify({ username: newUsername.trim(), password: newPassword }),
      });
      const d = await r.json() as { user?: { username: string }; error?: string };
      if (!r.ok) { setError(d.error ?? "Erro ao criar usuário"); return; }
      setSuccess(`Usuário "${d.user?.username}" criado com sucesso!`);
      setNewUsername(""); setNewPassword("");
      void load();
    } finally {
      setCreating(false);
    }
  }

  async function toggleRole(id: number, username: string, currentRole?: string) {
    const newRole = currentRole === "admin" ? "user" : "admin";
    const verb = newRole === "admin" ? "promover a administrador" : "remover permissão de administrador de";
    if (!confirm(`Deseja ${verb} "${username}"?`)) return;
    setError(""); setSuccess("");
    const r = await adminFetch(`/admin/users/${id}/role`, adminKey, {
      method: "PATCH",
      body: JSON.stringify({ role: newRole }),
    });
    const d = await r.json() as { user?: { username: string; role: string }; error?: string };
    if (!r.ok) { setError(d.error ?? "Erro ao alterar permissão"); return; }
    setSuccess(newRole === "admin"
      ? `"${username}" agora é administrador e pode acessar esta área com o próprio login.`
      : `"${username}" não é mais administrador.`);
    void load();
  }

  async function deleteUser(id: number, username: string) {
    if (!confirm(`Remover o usuário "${username}"?`)) return;
    await adminFetch(`/admin/users/${id}`, adminKey, { method: "DELETE" });
    void load();
  }

  async function resetPassword(id: number) {
    if (!resetPwd || resetPwd.length < 6) { setError("Senha deve ter pelo menos 6 caracteres"); return; }
    setError(""); setResetting(true);
    try {
      const r = await adminFetch(`/admin/users/${id}/reset-password`, adminKey, {
        method: "POST",
        body: JSON.stringify({ password: resetPwd }),
      });
      const d = await r.json() as { ok?: boolean; error?: string };
      if (!r.ok) { setError(d.error ?? "Erro ao redefinir senha"); return; }
      setSuccess("Senha redefinida com sucesso!");
      setResetId(null); setResetPwd("");
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-lg font-bold text-white mb-1">Gerenciar Acesso</h2>
        <p className="text-sm text-gray-500">
          O registro público está <span className="text-red-400 font-semibold">desabilitado</span>.
          Crie contas individualmente para cada pessoa que deve ter acesso ao app.
        </p>
      </div>

      {/* Criar usuário */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
        <h3 className="font-semibold text-white mb-4">Criar novo usuário</h3>
        <form onSubmit={createUser} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wide block mb-1">Usuário</label>
              <input
                type="text" value={newUsername} onChange={e => setNewUsername(e.target.value)}
                required minLength={3} placeholder="ex: joao_silva"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:border-green-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wide block mb-1">Senha</label>
              <input
                type="text" value={newPassword} onChange={e => setNewPassword(e.target.value)}
                required minLength={6} placeholder="mín. 6 caracteres"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:border-green-500 focus:outline-none"
              />
            </div>
          </div>
          {error && <p className="text-sm text-red-400">{error}</p>}
          {success && <p className="text-sm text-green-400">{success}</p>}
          <button type="submit" disabled={creating}
            className="px-4 py-2 bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black text-sm font-bold rounded-lg transition-colors">
            {creating ? "Criando…" : "Criar Usuário"}
          </button>
        </form>
      </div>

      {/* Lista de usuários */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-800">
          <h3 className="font-semibold text-white">Usuários ativos ({users.length})</h3>
        </div>
        {loading ? (
          <div className="py-8 text-center text-gray-500 text-sm">Carregando…</div>
        ) : users.length === 0 ? (
          <div className="py-8 text-center text-gray-500 text-sm">Nenhum usuário cadastrado.</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800/60">
                <th className="text-left px-5 py-3 text-xs text-gray-500 uppercase tracking-wide">Usuário</th>
                <th className="text-left px-5 py-3 text-xs text-gray-500 uppercase tracking-wide">ID</th>
                <th className="px-5 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/40">
              {users.map(u => (
                <React.Fragment key={u.id}>
                  <tr className="hover:bg-gray-800/30 transition-colors">
                    <td className="px-5 py-3 font-medium text-white">
                      {u.username}
                      {u.role === "admin" && (
                        <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-amber-500/15 text-amber-400 border border-amber-500/30 rounded">
                          Admin
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-gray-600 font-mono text-xs">#{u.id}</td>
                    <td className="px-5 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => void toggleRole(u.id, u.username, u.role)}
                          className={`px-3 py-1 text-xs border rounded-lg transition-colors ${
                            u.role === "admin"
                              ? "border-amber-500/30 text-amber-400 hover:bg-amber-500/10"
                              : "border-gray-600 text-gray-300 hover:bg-gray-700/40"
                          }`}>
                          {u.role === "admin" ? "Rebaixar" : "Promover"}
                        </button>
                        <button
                          onClick={() => { setResetId(resetId === u.id ? null : u.id); setResetPwd(""); setError(""); setSuccess(""); }}
                          className="px-3 py-1 text-xs border border-blue-500/30 text-blue-400 hover:bg-blue-500/10 rounded-lg transition-colors">
                          Senha
                        </button>
                        <button
                          onClick={() => void deleteUser(u.id, u.username)}
                          className="px-3 py-1 text-xs border border-red-500/30 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors">
                          Remover
                        </button>
                      </div>
                    </td>
                  </tr>
                  {resetId === u.id && (
                    <tr className="bg-blue-950/20">
                      <td colSpan={3} className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <input
                            type="text" value={resetPwd} onChange={e => setResetPwd(e.target.value)}
                            placeholder="Nova senha (mín. 6 chars)"
                            className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                          />
                          <button onClick={() => void resetPassword(u.id)} disabled={resetting}
                            className="px-3 py-1.5 text-xs bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-lg font-medium transition-colors">
                            {resetting ? "Salvando…" : "Salvar"}
                          </button>
                          <button onClick={() => { setResetId(null); setResetPwd(""); }}
                            className="text-gray-500 hover:text-white text-lg leading-none px-1">×</button>
                        </div>
                        {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
                        {success && <p className="text-xs text-green-400 mt-1">{success}</p>}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Main Admin page
// ────────────────────────────────────────────────────────────
export default function Admin() {
  const [adminKey, setAdminKey] = useState<string | null>(() => {
    const stored = getStoredKey();
    return stored || null;
  });
  const [tab, setTab] = useState<"sync" | "players" | "suggestions" | "managers" | "pesdb" | "analytics" | "feedback" | "users">("sync");
  const [stats, setStats] = useState<{ totalPlayers: number; totalCards: number } | null>(null);
  const [players, setPlayers] = useState<AdminPlayer[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<AdminPlayer | null>(null);

  const key = adminKey ?? "";

  const loadStats = useCallback(async () => {
    if (!key) return;
    const r = await adminFetch("/admin/stats", key);
    if (r.status === 401) { setAdminKey(null); setStoredKey(""); return; }
    const d = await r.json() as typeof stats;
    setStats(d);
  }, [key]);

  const loadPlayers = useCallback(async () => {
    if (!key) return;
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), limit: "30" });
    if (search) params.set("search", search);
    const r = await adminFetch(`/admin/players?${params}`, key);
    const d = await r.json() as { players?: AdminPlayer[]; total?: number };
    setPlayers(d.players ?? []);
    setTotal(d.total ?? 0);
    setLoading(false);
  }, [key, search, page]);

  useEffect(() => { void loadStats(); }, [loadStats]);
  useEffect(() => { void loadPlayers(); }, [loadPlayers]);

  if (!adminKey) {
    return <AuthScreen onAuth={k => { setStoredKey(k); setAdminKey(k); }} />;
  }

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      {/* Header */}
      <div className="border-b border-gray-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <a href="#/" className="flex items-center gap-2 text-green-400 hover:text-green-300 text-sm transition-colors">
            ← Voltar ao App
          </a>
          <span className="text-gray-700">|</span>
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-green-500/20 rounded flex items-center justify-center">
              <span className="text-green-400 text-xs">⚙</span>
            </div>
            <span className="font-bold text-white">APOLO GAMES</span>
            <span className="text-gray-500 text-sm">— Admin</span>
          </div>
        </div>
        <div className="flex items-center gap-6">
          {stats && (
            <>
              <div className="text-center">
                <p className="text-lg font-bold text-green-400">{stats.totalPlayers.toLocaleString()}</p>
                <p className="text-xs text-gray-500">Jogadores</p>
              </div>
              <div className="text-center">
                <p className="text-lg font-bold text-blue-400">{stats.totalCards.toLocaleString()}</p>
                <p className="text-xs text-gray-500">Cartas</p>
              </div>
            </>
          )}
          <button
            onClick={() => { setStoredKey(""); setAdminKey(null); }}
            className="text-xs text-gray-600 hover:text-gray-400 border border-gray-800 px-2 py-1 rounded"
          >
            Sair
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-800 px-6">
        <div className="flex gap-1">
          {([["sync", "Sincronização"], ["players", "Jogadores & Cartas"], ["suggestions", "Sugestões de Carta"], ["managers", "Técnicos"], ["pesdb", "Import pesdb"], ["analytics", "📊 Analytics"], ["feedback", "💬 Feedback"], ["users", "👥 Usuários"]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors ${tab === k ? "border-green-500 text-green-400" : "border-transparent text-gray-500 hover:text-gray-300"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="p-6 max-w-5xl mx-auto">
        {tab === "sync" && (
          <SyncPanel adminKey={key} onSynced={() => { void loadStats(); void loadPlayers(); }} />
        )}

        {tab === "suggestions" && <SugestoesPanel adminKey={key} />}
        {tab === "managers" && <ManagerSugestoesPanel adminKey={key} />}
        {tab === "pesdb" && <PesdbPanel adminKey={key} />}
        {tab === "analytics" && <AnalyticsPanel adminKey={key} />}
        {tab === "feedback" && <UserFeedbackPanel adminKey={key} />}
        {tab === "users" && <UsersPanel adminKey={key} />}

        {tab === "players" && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="relative flex-1 max-w-md">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">🔍</span>
                <input type="text" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Buscar jogador…"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg pl-9 pr-4 py-2 text-sm text-white focus:border-green-500 focus:outline-none" />
              </div>
              <span className="text-sm text-gray-500">{total.toLocaleString()} jogadores</span>
            </div>

            {loading ? (
              <div className="text-center py-12 text-gray-500">Carregando…</div>
            ) : players.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <p className="text-lg mb-2">Base vazia</p>
                <p className="text-sm">Sincronize um clube ou liga na aba Sincronização primeiro.</p>
              </div>
            ) : (
              <>
                <div className="overflow-hidden rounded-xl border border-gray-800">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-800 bg-gray-900/60">
                        {["Jogador", "Clube", "Pos", "Nº", "Cartas", ""].map(h => (
                          <th key={h} className="text-left px-4 py-3 text-xs text-gray-500 uppercase tracking-wide font-medium">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800/50">
                      {players.map(p => (
                        <tr key={p.id} className="hover:bg-gray-900/40 transition-colors">
                          <td className="px-4 py-3 font-medium text-white">
                            <span className="flex items-center gap-1.5">
                              {p.name}
                              {p.hasReferenceImage && <span title="Foto de referência cadastrada" className="text-blue-400 text-xs">📷</span>}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-gray-400 text-xs">{p.club}</td>
                          <td className="px-4 py-3">
                            <span className="px-1.5 py-0.5 bg-gray-800 rounded text-xs text-gray-300 font-mono">{p.position}</span>
                          </td>
                          <td className="px-4 py-3 text-gray-500 font-mono text-xs">{p.jerseyNumber ?? "—"}</td>
                          <td className="px-4 py-3">
                            {p.cardCount > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-green-500/10 text-green-400 text-xs font-medium">
                                {p.cardCount} carta{p.cardCount !== 1 ? "s" : ""}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-gray-800 text-gray-600 text-xs">sem carta</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button onClick={() => setSelected(p)}
                              className="px-3 py-1 text-xs border border-green-500/30 text-green-400 hover:bg-green-500/10 rounded-lg transition-colors">
                              Gerenciar
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between">
                  <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
                    className="px-3 py-1.5 text-sm border border-gray-700 rounded-lg disabled:opacity-30 hover:border-gray-500 transition-colors">
                    ← Anterior
                  </button>
                  <span className="text-sm text-gray-500">Página {page} de {Math.max(1, Math.ceil(total / 30))}</span>
                  <button onClick={() => setPage(p => p + 1)} disabled={page >= Math.ceil(total / 30)}
                    className="px-3 py-1.5 text-sm border border-gray-700 rounded-lg disabled:opacity-30 hover:border-gray-500 transition-colors">
                    Próxima →
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {selected && (
        <PlayerCardsPanel
          adminKey={key}
          player={selected}
          onClose={() => setSelected(null)}
          onChanged={() => { void loadStats(); void loadPlayers(); }}
        />
      )}
    </div>
  );
}

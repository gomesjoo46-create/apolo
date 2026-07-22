import React, { useState } from "react";
import { useGetManagers, getGetManagersQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Search, UserPlus, X, Upload, Loader2 } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { motion } from "framer-motion";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/context/AuthContext";
import { LoginModal } from "@/components/auth/LoginModal";
import { toast } from "sonner";

const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;

// ── Suggest Manager Modal ─────────────────────────────────────────────────────
function SugerirTecnicoModal({ token, onClose }: { token: string; onClose: () => void }) {
  const [name, setName] = useState("");
  const [nationality, setNationality] = useState("");
  const [playStyle, setPlayStyle] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { toast.error("Nome é obrigatório"); return; }
    setSubmitting(true);
    try {
      const r = await fetch(api("/manager-suggestions"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: name.trim(), nationality, playStyle, description }),
      });
      const d = await r.json() as { id?: number; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Erro ao enviar");
      toast.success("Sugestão enviada! O admin vai revisar em breve.");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 w-full max-w-md space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Sugerir Técnico</h2>
          <button onClick={onClose} className="text-gray-600 hover:text-gray-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 bg-yellow-500/8 border border-yellow-500/20 rounded-xl text-xs text-yellow-300/80">
          Só técnicos <strong className="text-yellow-300">oficialmente presentes no eFootball Mobile</strong> serão aprovados.
          Inclua o nome exato como aparece no jogo, se souber.
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
              Nome do Técnico *
            </label>
            <Input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Ex: Rúben Amorim"
              className="bg-gray-800 border-gray-700 text-white focus-visible:ring-green-500"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
              Nacionalidade
            </label>
            <Input
              value={nationality}
              onChange={e => setNationality(e.target.value)}
              placeholder="Ex: Portuguesa"
              className="bg-gray-800 border-gray-700 text-white focus-visible:ring-green-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
              Estilo de Jogo (no eFootball)
            </label>
            <Select value={playStyle} onValueChange={setPlayStyle}>
              <SelectTrigger className="bg-gray-800 border-gray-700 text-white">
                <SelectValue placeholder="Selecione se souber..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Posse de Bola">Posse de Bola</SelectItem>
                <SelectItem value="Contra-Ataque">Contra-Ataque</SelectItem>
                <SelectItem value="Pressão Alta">Pressão Alta</SelectItem>
                <SelectItem value="Bloco Baixo">Bloco Baixo</SelectItem>
                <SelectItem value="Bloco Médio">Bloco Médio</SelectItem>
                <SelectItem value="Jogo Direto">Jogo Direto</SelectItem>
                <SelectItem value="Gegenpressing">Gegenpressing</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wider">
              Observações (formações, onde viu, etc.)
            </label>
            <textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Ex: Disponível no modo Liga dos Campeões, usa 4-2-3-1..."
              rows={3}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white focus:border-green-500 focus:outline-none resize-none"
            />
          </div>

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-gray-700 text-gray-400 hover:text-white text-sm font-semibold transition-colors">
              Cancelar
            </button>
            <button type="submit" disabled={submitting || !name.trim()}
              className="flex-1 py-2.5 rounded-xl bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black text-sm font-bold transition-colors flex items-center justify-center gap-2">
              {submitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Enviando…</> : "Enviar Sugestão"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Gerentes() {
  const [search, setSearch] = useState("");
  const [playStyle, setPlayStyle] = useState("ALL");
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const { isAuthenticated, token } = useAuth();
  const debouncedSearch = useDebounce(search, 500);

  const params = {
    search: debouncedSearch || undefined,
    playStyle: playStyle === "ALL" ? undefined : playStyle,
  };

  const { data: managers, isLoading } = useGetManagers(params, {
    query: {
      queryKey: getGetManagersQueryKey(params),
    }
  });

  function handleSuggestClick() {
    if (!isAuthenticated) { setShowLogin(true); return; }
    setSuggestOpen(true);
  }

  return (
    <div className="p-8 max-w-7xl mx-auto w-full space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Gerentes</h1>
          <p className="text-muted-foreground">Técnicos verificados pela comunidade APOLO.</p>
        </div>
        <button onClick={handleSuggestClick}
          className="flex items-center gap-2 px-4 py-2.5 bg-green-500 hover:bg-green-400 text-black text-sm font-bold rounded-xl transition-colors flex-shrink-0">
          <UserPlus className="w-4 h-4" />
          Sugerir Técnico
        </button>
      </div>

      <div className="bg-card border border-card-border p-4 rounded-xl flex flex-col md:flex-row gap-4 items-center">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-background border-card-border focus-visible:ring-primary"
          />
        </div>
        <Select value={playStyle} onValueChange={setPlayStyle}>
          <SelectTrigger className="w-full md:w-[220px] bg-background border-card-border">
            <SelectValue placeholder="Estilo de Jogo" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todos os Estilos</SelectItem>
            <SelectItem value="Posse de Bola">Posse de Bola</SelectItem>
            <SelectItem value="Contra-Ataque">Contra-Ataque</SelectItem>
            <SelectItem value="Pressão Alta">Pressão Alta</SelectItem>
            <SelectItem value="Bloco Baixo">Bloco Baixo</SelectItem>
            <SelectItem value="Bloco Médio">Bloco Médio</SelectItem>
            <SelectItem value="Jogo Direto">Jogo Direto</SelectItem>
            <SelectItem value="Gegenpressing">Gegenpressing</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : !managers || managers.length === 0 ? (
        /* ── Empty state ──────────────────────────────────────────────────── */
        <div className="flex flex-col items-center justify-center py-24 text-center gap-6">
          <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center">
            <Upload className="w-9 h-9 text-primary/60" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white mb-2">Nenhum técnico cadastrado ainda</h2>
            <p className="text-muted-foreground text-sm max-w-sm leading-relaxed">
              Os técnicos aparecem aqui após serem verificados pelo admin.
              Conhece um técnico que está no eFootball Mobile? Sugira!
            </p>
          </div>
          <button onClick={handleSuggestClick}
            className="flex items-center gap-2 px-6 py-3 bg-green-500 hover:bg-green-400 text-black font-bold rounded-xl transition-colors">
            <UserPlus className="w-5 h-5" />
            Sugerir o primeiro técnico
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {managers.map((manager, index) => (
            <ManagerCard key={manager.id} manager={manager} index={index} />
          ))}
        </div>
      )}

      {suggestOpen && <SugerirTecnicoModal token={token ?? ""} onClose={() => setSuggestOpen(false)} />}
      {showLogin && <LoginModal onClose={() => setShowLogin(false)} onSuccess={() => setShowLogin(false)} />}
    </div>
  );
}

// ── Manager Card ──────────────────────────────────────────────────────────────
interface ManagerData {
  id: number;
  name: string;
  nationality: string;
  playStyle: string;
  supportedFormations: string[];
  possession?: number | null;
  pressing?: number | null;
  attacking?: number | null;
  defending?: number | null;
  description?: string | null;
}

const STYLE_COLORS: Record<string, string> = {
  "Posse de Bola": "#3b82f6",
  "Gegenpressing": "#ef4444",
  "Contra-Ataque": "#f59e0b",
  "Bloco Baixo": "#6b7280",
  "Pressão Alta": "#a855f7",
  "Jogo Direto": "#22c55e",
  "Bloco Médio": "#14b8a6",
};

function ManagerCard({ manager, index }: { manager: ManagerData; index: number }) {
  const styleColor = STYLE_COLORS[manager.playStyle] ?? "#6b7280";
  const stats = [
    { label: "Posse", value: manager.possession },
    { label: "Pressão", value: manager.pressing },
    { label: "Ataque", value: manager.attacking },
    { label: "Defesa", value: manager.defending },
  ].filter(s => s.value != null) as { label: string; value: number }[];

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.05 }}
      className="bg-card border border-card-border rounded-xl p-5 space-y-4 hover:border-primary/30 transition-all"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-lg font-bold text-white leading-tight truncate">{manager.name}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{manager.nationality}</p>
        </div>
        <Badge style={{ backgroundColor: `${styleColor}20`, color: styleColor, borderColor: `${styleColor}40` }}
          className="text-[10px] font-bold shrink-0 border">
          {manager.playStyle}
        </Badge>
      </div>

      {manager.description && (
        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">{manager.description}</p>
      )}

      {stats.length > 0 && (
        <div className="space-y-2">
          {stats.map(({ label, value }) => (
            <div key={label}>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-muted-foreground">{label}</span>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="font-mono font-bold text-foreground">{value}</span>
                  </TooltipTrigger>
                  <TooltipContent>{label}: {value}/100</TooltipContent>
                </Tooltip>
              </div>
              <Progress value={value} className="h-1.5" />
            </div>
          ))}
        </div>
      )}

      {manager.supportedFormations && manager.supportedFormations.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {manager.supportedFormations.map(f => (
            <span key={f} className="px-2 py-0.5 rounded-full bg-background border border-card-border text-[10px] font-mono text-muted-foreground">
              {f}
            </span>
          ))}
        </div>
      )}
    </motion.div>
  );
}

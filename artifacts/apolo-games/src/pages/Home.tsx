import React, { useRef } from "react";
import { useGetPlayerStats, useGetTopPlayers, getGetTopPlayersQueryKey } from "@workspace/api-client-react";
import {
  Target, Users, ShieldAlert, LineChart, IdCard, Scale,
  BookA, UserCog, Lightbulb, ChevronRight,
} from "lucide-react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { OverallBadge } from "@/components/PlayerCard";

// ── Quick-access shortcuts for mobile grid ────────────────────────────────
const SHORTCUTS = [
  { path: "/jogadores",    label: "Jogadores",   icon: Users,       color: "#22c55e" },
  { path: "/gerentes",     label: "Gerentes",    icon: UserCog,     color: "#3b82f6" },
  { path: "/sugerir",      label: "Comunidade",  icon: Lightbulb,   color: "#f59e0b" },
  { path: "/comparador",   label: "Comparador",  icon: Scale,       color: "#a855f7" },
  { path: "/formacoes",    label: "Formações",   icon: ShieldAlert, color: "#ef4444" },
  { path: "/analise",      label: "Análise",     icon: LineChart,   color: "#06b6d4" },
  { path: "/ficha",        label: "Ficha",       icon: IdCard,      color: "#f97316" },
  { path: "/dicionario",   label: "Dicionário",  icon: BookA,       color: "#8b5cf6" },
];

// ── Stat color helper ─────────────────────────────────────────────────────
function statColor(v: number | null | undefined) {
  const n = v ?? 0;
  if (n >= 90) return "#f59e0b";
  if (n >= 80) return "#22c55e";
  if (n >= 70) return "#3b82f6";
  return "#6b7280";
}

// ── Compact carousel card ─────────────────────────────────────────────────
function CarouselCard({ player }: { player: ReturnType<typeof useGetTopPlayers>["data"] extends Array<infer T> ? T : never }) {
  const stats = [
    { k: "PAC", v: player.pace },
    { k: "SHO", v: player.shooting },
    { k: "PAS", v: player.passing },
    { k: "DRI", v: player.dribbling },
    { k: "DEF", v: player.defending },
    { k: "PHY", v: player.physical },
  ];

  return (
    <div className="flex-shrink-0 w-36 bg-card border border-card-border rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-3 py-2 bg-sidebar-accent/30 flex items-center justify-between">
        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
          {player.position}
        </span>
        <OverallBadge overall={player.overall} className="text-xs px-1.5 py-0" />
      </div>
      {/* Body */}
      <div className="px-3 py-2.5">
        <p className="text-xs font-bold text-white truncate leading-tight mb-0.5">{player.name}</p>
        <p className="text-[10px] text-muted-foreground truncate mb-2.5">{player.club}</p>
        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
          {stats.map(({ k, v }) => (
            <div key={k} className="flex justify-between items-center">
              <span className="text-[9px] text-muted-foreground font-medium">{k}</span>
              <span className="text-[10px] font-mono font-bold" style={{ color: statColor(v) }}>
                {v ?? "—"}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main Home page ────────────────────────────────────────────────────────
export default function Home() {
  const { data: stats, isLoading } = useGetPlayerStats({
    query: { queryKey: ["/api/players/stats"] }
  });

  const { data: topPlayers } = useGetTopPlayers(
    { limit: 12 },
    { query: { queryKey: getGetTopPlayersQueryKey({ limit: 12 }) } }
  );

  const carouselRef = useRef<HTMLDivElement>(null);

  return (
    <div className="w-full max-w-7xl mx-auto">
      {/* ── Hero ─────────────────────────────────────────────────────── */}
      <div className="p-4 md:p-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-2xl bg-card border border-card-border p-6 md:p-12"
        >
          <div className="absolute top-0 right-0 -mr-20 -mt-20 w-64 h-64 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 max-w-2xl space-y-3">
            <h1 className="text-2xl md:text-5xl font-bold tracking-tight text-white leading-tight">
              Domine o eFootball com{" "}
              <span className="text-primary">Precisão Analítica</span>
            </h1>
            <p className="text-sm md:text-lg text-muted-foreground leading-relaxed">
              A plataforma definitiva de inteligência esportiva para jogadores competitivos de eFootball 2026.
            </p>
          </div>
        </motion.div>
      </div>

      {/* ── Stats row ────────────────────────────────────────────────── */}
      <div className="px-4 md:px-8">
        <div className="grid grid-cols-3 md:grid-cols-3 gap-3">
          {[
            { icon: Users,       label: "Jogadores",   value: isLoading ? "…" : String(stats?.total ?? 0) },
            { icon: Target,      label: "Overall médio", value: isLoading ? "…" : String(Math.round(stats?.avgOverall ?? 0)) },
            { icon: ShieldAlert, label: "Banco",        value: "Online",  highlight: true },
          ].map(({ icon: Icon, label, value, highlight }) => (
            <motion.div
              key={label}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-card border border-card-border rounded-xl p-3 md:p-6 flex flex-col md:flex-row md:items-center md:gap-4"
            >
              <div className="hidden md:flex p-3 bg-primary/10 text-primary rounded-lg flex-shrink-0">
                <Icon className="w-6 h-6" />
              </div>
              <div>
                <p className="text-[10px] md:text-sm font-medium text-muted-foreground leading-none mb-1">{label}</p>
                <p className={`text-lg md:text-2xl font-bold leading-none ${highlight ? "text-primary" : "text-white"}`}>
                  {value}
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      {/* ── Mobile: shortcuts grid ───────────────────────────────────── */}
      <div className="md:hidden px-4 mt-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider">Acesso Rápido</h2>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {SHORTCUTS.map(({ path, label, icon: Icon, color }) => (
            <Link key={path} href={path}>
              <div className="flex flex-col items-center gap-1.5 p-2 rounded-xl bg-card border border-card-border active:scale-95 transition-transform">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                  style={{ backgroundColor: `${color}18` }}
                >
                  <Icon className="w-4 h-4" style={{ color }} />
                </div>
                <span className="text-[9px] font-semibold text-muted-foreground text-center leading-tight">{label}</span>
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* ── Mobile: top players carousel ─────────────────────────────── */}
      {topPlayers && topPlayers.length > 0 && (
        <div className="md:hidden mt-5">
          <div className="px-4 flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">Destaques</h2>
            <Link href="/jogadores" className="flex items-center gap-1 text-xs text-primary font-medium">
              Ver todos <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div
            ref={carouselRef}
            className="flex gap-3 overflow-x-auto pb-3 px-4 scrollbar-hide"
            style={{ scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch" }}
          >
            {topPlayers.map(p => (
              <div key={p.id} style={{ scrollSnapAlign: "start" }}>
                <CarouselCard player={p} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Desktop: feature cards (unchanged) ───────────────────────── */}
      <div className="hidden md:block px-8 mt-6 pb-8">
        <div className="grid grid-cols-3 gap-6">
          <Link href="/formacoes" className="block group">
            <div className="h-full bg-card border border-card-border rounded-xl p-6 hover:border-primary/50 transition-all duration-300">
              <ShieldAlert className="w-8 h-8 text-primary mb-4" />
              <h3 className="text-xl font-bold text-white mb-2 group-hover:text-primary transition-colors">Defesa Impenetrável</h3>
              <p className="text-sm text-muted-foreground">
                Explore as melhores formações táticas para garantir solidez defensiva e contra-ataques letais.
              </p>
            </div>
          </Link>

          <Link href="/gerentes" className="block group">
            <div className="h-full bg-card border border-card-border rounded-xl p-6 hover:border-primary/50 transition-all duration-300">
              <Users className="w-8 h-8 text-primary mb-4" />
              <h3 className="text-xl font-bold text-white mb-2 group-hover:text-primary transition-colors">Sinergia de Gerentes</h3>
              <p className="text-sm text-muted-foreground">
                Encontre o treinador perfeito para o seu estilo de jogo e maximize a química da sua equipe.
              </p>
            </div>
          </Link>

          <Link href="/comparador" className="block group">
            <div className="h-full bg-card border border-card-border rounded-xl p-6 hover:border-primary/50 transition-all duration-300">
              <LineChart className="w-8 h-8 text-primary mb-4" />
              <h3 className="text-xl font-bold text-white mb-2 group-hover:text-primary transition-colors">IA Analítica</h3>
              <p className="text-sm text-muted-foreground">
                Compare atributos milimétricos entre jogadores para tomar decisões precisas sobre quem escalar.
              </p>
            </div>
          </Link>
        </div>
      </div>

      {/* ── Mobile: bottom padding ────────────────────────────────────── */}
      <div className="md:hidden h-6" />
    </div>
  );
}

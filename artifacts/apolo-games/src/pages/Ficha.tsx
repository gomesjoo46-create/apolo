import React, { useState, useEffect, useCallback } from "react";
import { useGetPlayers, getGetPlayersQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ApoloCard } from "@/components/ApoloCard";

// ── Types ─────────────────────────────────────────────────────────────────
const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;

type StatKey = "pace" | "shooting" | "passing" | "dribbling" | "defending" | "physical";
const ALL_STATS: StatKey[] = ["pace", "shooting", "passing", "dribbling", "defending", "physical"];

const STAT_LABELS: Record<StatKey, { short: string; long: string; abr: string }> = {
  pace:      { short: "Ritmo",    long: "Ritmo (PAC)",        abr: "PAC" },
  shooting:  { short: "Chute",    long: "Finalização (SHO)",   abr: "SHO" },
  passing:   { short: "Passe",    long: "Passe (PAS)",         abr: "PAS" },
  dribbling: { short: "Drible",   long: "Drible (DRI)",        abr: "DRI" },
  defending: { short: "Defesa",   long: "Defesa (DEF)",        abr: "DEF" },
  physical:  { short: "Físico",   long: "Físico (PHY)",        abr: "PHY" },
};

const GROWTH_COLORS: Record<string, string> = {
  Explosivo: "#ef4444",
  Equilibrado: "#3b82f6",
  Fixo: "#6b7280",
};

interface PlayerCard {
  id: number; variant: string; overall: number | null;
  pace: number | null; shooting: number | null; passing: number | null;
  dribbling: number | null; defending: number | null; physical: number | null;
  maxPace: number | null; maxShooting: number | null; maxPassing: number | null;
  maxDribbling: number | null; maxDefending: number | null; maxPhysical: number | null;
  growthType: string | null; skills: string[] | null; source: string;
}

interface PlayerData {
  id: number; name: string; club: string; position: string;
  nationality: string | null; age: number | null; overall: number | null;
}

function maxKey(stat: StatKey): keyof PlayerCard {
  return `max${stat.charAt(0).toUpperCase()}${stat.slice(1)}` as keyof PlayerCard;
}

function getCurrent(card: PlayerCard, stat: StatKey): number {
  return (card[stat as keyof PlayerCard] as number | null) ?? 0;
}

function getMaxCap(card: PlayerCard, stat: StatKey): number | null {
  return card[maxKey(stat)] as number | null;
}

// Each non-capped stat gets an estimated ceiling: current + 12, bounded at 99.
// Stats at 0 (missing data) don't get an estimate — they stay out of the pool.
const ESTIMATED_CAP_BONUS = 12;

function getEffectiveCap(card: PlayerCard, stat: StatKey): number | null {
  const real = getMaxCap(card, stat);
  if (real != null) return real;
  const cur = getCurrent(card, stat);
  if (cur <= 0) return null; // no stat data → skip entirely
  return Math.min(99, cur + ESTIMATED_CAP_BONUS);
}

function isEstimatedCap(card: PlayerCard, stat: StatKey): boolean {
  return getMaxCap(card, stat) == null && getCurrent(card, stat) > 0;
}

function cardHasAnyStats(card: PlayerCard): boolean {
  return ALL_STATS.some(k => getCurrent(card, k) > 0);
}

function cardHasRealCaps(card: PlayerCard): boolean {
  return ALL_STATS.some(k => getMaxCap(card, k) != null);
}

// ── Auto-distribution algorithm (Strategy 1: Foco Total) ──────────────────
// Uses effective caps (real or estimated). `cap` is always a number here.
function autoDistribute(
  card: PlayerCard,
  priority: StatKey[],
  protected_: StatKey[],
): Record<StatKey, number> {
  const current: Record<StatKey, number> = {} as Record<StatKey, number>;
  const cap: Record<StatKey, number | null> = {} as Record<StatKey, number | null>;
  for (const k of ALL_STATS) {
    current[k] = getCurrent(card, k);
    cap[k] = getEffectiveCap(card, k); // null only if stat value is 0
  }

  let pool = ALL_STATS.reduce((s, k) => cap[k] != null ? s + (cap[k]! - current[k]) : s, 0);
  const result: Record<StatKey, number> = { ...current };

  for (const k of priority) {
    if (cap[k] == null) continue;
    const room = cap[k]! - current[k];
    const gain = Math.max(0, Math.min(pool, room));
    result[k] = current[k] + gain;
    pool -= gain;
  }

  const others = ALL_STATS.filter(k => !priority.includes(k) && !protected_.includes(k) && cap[k] != null);
  const totalRoom = others.reduce((s, k) => s + (cap[k]! - current[k]), 0);

  if (totalRoom > 0 && pool > 0) {
    const beforeRound: Record<StatKey, number> = {} as Record<StatKey, number>;
    let allocated = 0;
    for (const k of others) {
      const room = cap[k]! - current[k];
      const share = (room / totalRoom) * pool;
      beforeRound[k] = share;
      const gain = Math.min(Math.floor(share), room);
      result[k] = current[k] + gain;
      allocated += gain;
    }
    let remainder = Math.round(pool) - allocated;
    const sorted = [...others].sort((a, b) => (beforeRound[b] % 1) - (beforeRound[a] % 1));
    for (const k of sorted) {
      if (remainder <= 0) break;
      const room = cap[k]! - result[k];
      if (room > 0) { result[k]++; remainder--; }
    }
  }

  return result;
}

// ── Proportional distribution helper ──────────────────────────────────────
function distributeProportional(
  pool: number,
  eligible: StatKey[],
  current: Record<StatKey, number>,
  cap: Record<StatKey, number | null>,
  result: Record<StatKey, number>,
): void {
  const totalRoom = eligible.reduce((s, k) => cap[k] != null ? s + (cap[k]! - current[k]) : s, 0);
  if (totalRoom <= 0 || pool <= 0) return;
  const beforeRound: Partial<Record<StatKey, number>> = {};
  let allocated = 0;
  for (const k of eligible) {
    if (cap[k] == null) continue;
    const room = cap[k]! - current[k];
    const share = (room / totalRoom) * pool;
    beforeRound[k] = share;
    const gain = Math.min(Math.floor(share), room);
    result[k] = (result[k] ?? current[k]) + gain;
    allocated += gain;
  }
  let remainder = Math.round(pool) - allocated;
  const sorted = eligible.filter(k => cap[k] != null).sort((a, b) => (beforeRound[b]! % 1) - (beforeRound[a]! % 1));
  for (const k of sorted) {
    if (remainder <= 0) break;
    const room = cap[k]! - result[k];
    if (room > 0) { result[k]++; remainder--; }
  }
}

// ── Strategy 2: Equilíbrio Tático — 60% pool to priority (proportional), 40% to others ──
function strategyEquilibrioTatico(
  card: PlayerCard,
  priority: StatKey[],
  protected_: StatKey[],
): Record<StatKey, number> {
  const current: Record<StatKey, number> = {} as Record<StatKey, number>;
  const cap: Record<StatKey, number | null> = {} as Record<StatKey, number | null>;
  for (const k of ALL_STATS) { current[k] = getCurrent(card, k); cap[k] = getEffectiveCap(card, k); }

  const totalPool = ALL_STATS.reduce((s, k) => cap[k] != null ? s + (cap[k]! - current[k]) : s, 0);
  const result: Record<StatKey, number> = { ...current };

  const priEligible = priority.filter(k => cap[k] != null);
  const otherEligible = ALL_STATS.filter(k => !priority.includes(k) && !protected_.includes(k) && cap[k] != null);

  let priPool = priEligible.length > 0 ? Math.round(totalPool * 0.6) : 0;
  let otherPool = totalPool - priPool;

  const priRoom = priEligible.reduce((s, k) => s + (cap[k]! - current[k]), 0);
  if (priPool > priRoom) { otherPool += priPool - priRoom; priPool = priRoom; }

  distributeProportional(priPool, priEligible, current, cap, result);
  distributeProportional(otherPool, otherEligible, current, cap, result);
  return result;
}

// ── Strategy 3: Crescimento Geral — all non-protected share proportionally (no priority) ──
function strategyCrescimentoGeral(
  card: PlayerCard,
  protected_: StatKey[],
): Record<StatKey, number> {
  const current: Record<StatKey, number> = {} as Record<StatKey, number>;
  const cap: Record<StatKey, number | null> = {} as Record<StatKey, number | null>;
  for (const k of ALL_STATS) { current[k] = getCurrent(card, k); cap[k] = getEffectiveCap(card, k); }

  const totalPool = ALL_STATS.reduce((s, k) => cap[k] != null ? s + (cap[k]! - current[k]) : s, 0);
  const result: Record<StatKey, number> = { ...current };

  const eligible = ALL_STATS.filter(k => !protected_.includes(k) && cap[k] != null);
  distributeProportional(totalPool, eligible, current, cap, result);
  return result;
}

// ── Strategy definitions ───────────────────────────────────────────────────
const STRATEGIES = [
  {
    id: "foco",
    name: "Foco Total",
    description: "Prioridades maximizadas primeiro. Restante distribuído nas demais.",
    color: "#ef4444",
    accent: "red",
  },
  {
    id: "equilibrio",
    name: "Equilíbrio Tático",
    description: "60% do pool nas prioridades, 40% proporcional nos demais.",
    color: "#3b82f6",
    accent: "blue",
  },
  {
    id: "geral",
    name: "Crescimento Geral",
    description: "Todos os atributos crescem proporcionalmente. Sem bônus de prioridade.",
    color: "#22c55e",
    accent: "green",
  },
] as const;

// ── Simple stat bar ────────────────────────────────────────────────────────
function StatBar({ label, value, max = 99, accent }: {
  label: string; value: number | null | undefined; max?: number; accent?: string;
}) {
  const val = value ?? 0;
  const pct = Math.min(100, Math.max(0, (val / max) * 100));
  let color = "#3b82f6";
  if (val >= 90) color = "#f59e0b";
  else if (val >= 80) color = accent ?? "#22c55e";
  else if (val >= 70) color = "#3b82f6";
  else color = "#6b7280";

  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-sm">
        <span className="text-gray-400 font-medium">{label}</span>
        <span className="font-mono font-bold text-white">{val > 0 ? val : "—"}</span>
      </div>
      <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all duration-300"
          style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

// ── Growth stat row with slider ────────────────────────────────────────────
function GrowthSlider({
  stat, currentVal, maxCap, plannedVal, isProtected, isPriority, poolUsed, totalPool,
  isEstimated, onManualChange,
}: {
  stat: StatKey; currentVal: number; maxCap: number; plannedVal: number;
  isProtected: boolean; isPriority: boolean; poolUsed: number; totalPool: number;
  isEstimated?: boolean;
  onManualChange: (val: number) => void;
}) {
  const gain = plannedVal - currentVal;
  const pct = maxCap > currentVal ? (gain / (maxCap - currentVal)) * 100 : 0;

  let borderColor = "#374151";
  if (isPriority) borderColor = "#22c55e";
  else if (isProtected) borderColor = "#3b82f6";

  return (
    <div className="rounded-xl border p-3 space-y-2 transition-colors"
      style={{ borderColor }}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 flex-wrap">
          {isPriority && <span className="text-green-400 text-xs font-bold px-1.5 py-0.5 bg-green-500/10 rounded">▲ PRIORIDADE</span>}
          {isProtected && <span className="text-blue-400 text-xs font-bold px-1.5 py-0.5 bg-blue-500/10 rounded">🔒 PROTEGIDO</span>}
          <span className="font-semibold text-white text-sm">{STAT_LABELS[stat].short}</span>
          {isEstimated && (
            <span className="text-[9px] font-bold px-1 py-0.5 bg-amber-500/10 border border-amber-500/30 text-amber-400 rounded tracking-wide">
              ~ estimado
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-sm font-mono">
          <span className="text-gray-500">{currentVal}</span>
          <span className="text-gray-600">→</span>
          <span className="font-bold text-white">{plannedVal}</span>
          <span className="text-gray-600">/</span>
          <span className={isEstimated ? "text-amber-400/70" : "text-gray-400"}>{maxCap}</span>
        </div>
      </div>

      <div className="space-y-1">
        <input
          type="range"
          min={currentVal}
          max={maxCap}
          value={plannedVal}
          disabled={isProtected}
          onChange={e => onManualChange(Number(e.target.value))}
          className="w-full accent-green-500 disabled:opacity-40 disabled:cursor-not-allowed"
        />
        <div className="flex justify-between text-xs text-gray-600">
          <span>atual: {currentVal}</span>
          {gain > 0 && <span className="text-green-400">+{gain} pts</span>}
          <span>{isEstimated ? "teto ~" : "teto:"} {maxCap}</span>
        </div>
      </div>

      <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all duration-300"
          style={{ width: `${pct}%`, backgroundColor: isPriority ? "#22c55e" : isProtected ? "#3b82f6" : "#6b7280" }} />
      </div>
    </div>
  );
}

// ── Variant tab badge ──────────────────────────────────────────────────────
const VARIANT_COLORS: Record<string, string> = {
  Base: "#6b7280", Destaque: "#3b82f6", "Big Time": "#a855f7", "Show Time": "#06b6d4",
  Épico: "#f59e0b", Lenda: "#ef4444", "Contrato Selecionado": "#22c55e",
};

// ── Growth Planner component ───────────────────────────────────────────────
function GrowthPlanner({ card }: { card: PlayerCard }) {
  const [priority, setPriority] = useState<StatKey[]>([]);
  const [protected_, setProtected] = useState<StatKey[]>([]);
  const [options, setOptions] = useState<Record<string, Record<StatKey, number>> | null>(null);
  const [planned, setPlanned] = useState<Record<StatKey, number> | null>(null);
  const [step, setStep] = useState<"setup" | "options" | "result">("setup");
  const [chosenStrategy, setChosenStrategy] = useState<string | null>(null);

  // Use effective caps (real or estimated) — excludes stats at 0
  const statsWithEffectiveCap = ALL_STATS.filter(k => getEffectiveCap(card, k) != null);
  const allEstimated = !cardHasRealCaps(card); // true = no admin caps at all

  function togglePriority(k: StatKey) {
    if (protected_.includes(k)) return;
    setPriority(p => p.includes(k) ? p.filter(x => x !== k) : p.length < 3 ? [...p, k] : p);
  }

  function toggleProtected(k: StatKey) {
    if (priority.includes(k)) return;
    setProtected(p => p.includes(k) ? p.filter(x => x !== k) : p.length < 2 ? [...p, k] : p);
  }

  function calculate() {
    const computed = {
      foco:       autoDistribute(card, priority, protected_),
      equilibrio: strategyEquilibrioTatico(card, priority, protected_),
      geral:      strategyCrescimentoGeral(card, protected_),
    };
    setOptions(computed);
    setStep("options");
  }

  function chooseOption(strategyId: string) {
    if (!options) return;
    setPlanned(options[strategyId]);
    setChosenStrategy(strategyId);
    setStep("result");
  }

  function manualChange(stat: StatKey, val: number) {
    if (!planned) return;
    const cap = getEffectiveCap(card, stat) ?? val;
    setPlanned({ ...planned, [stat]: Math.max(getCurrent(card, stat), Math.min(val, cap)) });
  }

  const totalPool = statsWithEffectiveCap.reduce((s, k) => s + (getEffectiveCap(card, k)! - getCurrent(card, k)), 0);
  const usedPool = planned ? statsWithEffectiveCap.reduce((s, k) => s + (planned[k] - getCurrent(card, k)), 0) : 0;
  const growthColor = card.growthType ? (GROWTH_COLORS[card.growthType] ?? "#6b7280") : "#6b7280";

  return (
    <div className="mt-6 space-y-5">
      {card.growthType && (
        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-gray-800" />
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border text-sm font-semibold"
            style={{ borderColor: growthColor, color: growthColor, backgroundColor: `${growthColor}10` }}>
            <span>⚡</span>
            <span>Tipo de Crescimento: {card.growthType}</span>
          </div>
          <div className="h-px flex-1 bg-gray-800" />
        </div>
      )}

      {/* ── Step 1: Setup ──────────────────────────────────────────────── */}
      {step === "setup" && (
        <div className="space-y-5">

          {/* Estimated cap notice */}
          {allEstimated && (
            <div className="flex items-start gap-3 px-4 py-3 bg-amber-500/8 border border-amber-500/25 rounded-xl">
              <span className="text-amber-400 text-base leading-none mt-0.5">~</span>
              <div>
                <p className="text-xs font-semibold text-amber-300">Teto estimado</p>
                <p className="text-[11px] text-amber-400/70 mt-0.5 leading-snug">
                  Esta carta ainda não tem teto real cadastrado. O planejador usa uma estimativa de +{ESTIMATED_CAP_BONUS} pts por atributo.
                  Os resultados são aproximados — o admin pode adicionar os valores reais a qualquer momento.
                </p>
              </div>
            </div>
          )}

          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 space-y-3">
            <div>
              <h4 className="text-sm font-semibold text-white mb-0.5">
                1. Prioridades <span className="text-gray-500 font-normal">(até 3 — recebem o máximo de pontos)</span>
              </h4>
              <p className="text-xs text-gray-600">Atributos que você quer maximizar primeiro.</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {ALL_STATS.map(k => {
                const effCap = getEffectiveCap(card, k);
                const hasCap = effCap != null;
                const isEstimated = hasCap && isEstimatedCap(card, k);
                const isSelected = priority.includes(k);
                const isProtectedStat = protected_.includes(k);
                const disabled = !hasCap || isProtectedStat || (!isSelected && priority.length >= 3);
                return (
                  <button key={k} type="button"
                    onClick={() => togglePriority(k)}
                    disabled={disabled}
                    className="flex items-center justify-between px-3 py-2 rounded-lg border text-sm transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                    style={isSelected
                      ? { borderColor: "#22c55e", backgroundColor: "#22c55e20", color: "#22c55e" }
                      : { borderColor: "#374151", color: "#9ca3af" }}>
                    <span className="font-medium">{STAT_LABELS[k].short}</span>
                    <div className="text-right text-xs">
                      <div className="font-mono">{getCurrent(card, k)}</div>
                      {hasCap && (
                        <div className={isEstimated ? "text-amber-500/60" : "text-gray-600"}>
                          {isEstimated ? "~" : ""}/{effCap}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 space-y-3">
            <div>
              <h4 className="text-sm font-semibold text-white mb-0.5">
                2. Protegidos <span className="text-gray-500 font-normal">(até 2 — não recebem pontos)</span>
              </h4>
              <p className="text-xs text-gray-600">Atributos que devem permanecer no valor atual.</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {ALL_STATS.map(k => {
                const isSelected = protected_.includes(k);
                const isPriority = priority.includes(k);
                const disabled = isPriority || (!isSelected && protected_.length >= 2);
                return (
                  <button key={k} type="button"
                    onClick={() => toggleProtected(k)}
                    disabled={disabled}
                    className="flex items-center justify-between px-3 py-2 rounded-lg border text-sm transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                    style={isSelected
                      ? { borderColor: "#3b82f6", backgroundColor: "#3b82f620", color: "#3b82f6" }
                      : { borderColor: "#374151", color: "#9ca3af" }}>
                    <span className="font-medium">{STAT_LABELS[k].short}</span>
                    <span className="font-mono text-xs">{getCurrent(card, k)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={calculate}
            className="w-full py-3 bg-green-500 hover:bg-green-400 text-black font-bold rounded-xl text-sm transition-colors">
            Ver 3 Opções de Crescimento →
          </button>
        </div>
      )}

      {/* ── Step 2: Options ─────────────────────────────────────────────── */}
      {step === "options" && options && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-white">Escolha uma estratégia</h4>
            <button type="button" onClick={() => setStep("setup")}
              className="text-xs text-gray-500 hover:text-gray-300 border border-gray-700 px-3 py-1.5 rounded-lg transition-colors">
              ← Ajustar
            </button>
          </div>

          {allEstimated && (
            <p className="text-[11px] text-amber-400/60 flex items-center gap-1">
              <span>~</span> Projeções baseadas em teto estimado (+{ESTIMATED_CAP_BONUS} pts/atributo)
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {STRATEGIES.map(strategy => {
              const dist = options[strategy.id];
              const pts = statsWithEffectiveCap.reduce((s, k) => s + (dist[k] - getCurrent(card, k)), 0);
              return (
                <div key={strategy.id}
                  className="rounded-2xl border p-4 flex flex-col gap-3 transition-colors"
                  style={{ borderColor: `${strategy.color}40`, backgroundColor: `${strategy.color}08` }}>
                  {/* Header */}
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: strategy.color }} />
                      <span className="font-bold text-sm text-white">{strategy.name}</span>
                    </div>
                    <p className="text-[11px] text-gray-500 leading-tight">{strategy.description}</p>
                  </div>

                  {/* Stat projection */}
                  <div className="space-y-1.5 flex-1">
                    {ALL_STATS.map(k => {
                      const effCap = getEffectiveCap(card, k);
                      const curr = getCurrent(card, k);
                      const proj = dist[k];
                      const gain = proj - curr;
                      const isProtectedStat = protected_.includes(k);
                      const isPriority = priority.includes(k);
                      const estimated = isEstimatedCap(card, k);
                      return (
                        <div key={k} className="flex items-center justify-between text-xs">
                          <span className={`w-14 shrink-0 ${curr > 0 ? "text-gray-500" : "text-gray-700"}`}>
                            {STAT_LABELS[k].abr}
                            {isPriority && <span className="ml-0.5 text-green-500">▲</span>}
                            {isProtectedStat && <span className="ml-0.5 text-blue-400">🔒</span>}
                            {estimated && <span className="ml-0.5 text-amber-500/60">~</span>}
                          </span>
                          <div className="flex-1 mx-2 h-1 bg-gray-800 rounded-full overflow-hidden">
                            {effCap != null && curr > 0 && (
                              <div className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${(proj / effCap) * 100}%`,
                                  backgroundColor: strategy.color,
                                  opacity: estimated ? 0.5 : 0.75,
                                }} />
                            )}
                          </div>
                          <span className="font-mono font-bold text-white w-6 text-right">{proj > 0 ? proj : "—"}</span>
                          {gain > 0 ? (
                            <span className="font-mono text-[10px] ml-1 w-7 text-right" style={{ color: strategy.color }}>+{gain}</span>
                          ) : (
                            <span className="w-7 ml-1" />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Points used */}
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-gray-800">
                    <span className="text-gray-600">Pontos alocados</span>
                    <span className="font-mono font-bold" style={{ color: strategy.color }}>
                      {pts} / {totalPool}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => chooseOption(strategy.id)}
                    className="w-full py-2 rounded-xl text-xs font-bold transition-colors"
                    style={{ backgroundColor: strategy.color, color: strategy.id === "geral" ? "#000" : "#fff" }}>
                    Escolher esta →
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Step 3: Result / fine-tune ──────────────────────────────────── */}
      {step === "result" && planned && (() => {
        const strategyInfo = STRATEGIES.find(s => s.id === chosenStrategy);
        return (
          <div className="space-y-4">
            <div className="flex items-center justify-between bg-gray-900 border border-gray-800 rounded-xl px-4 py-3">
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-wide">Pontos alocados</p>
                <p className="text-2xl font-bold text-white font-mono">{usedPool}
                  <span className="text-gray-500 text-sm font-normal"> / {totalPool}</span>
                </p>
              </div>
              {strategyInfo && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-bold"
                  style={{ borderColor: `${strategyInfo.color}50`, color: strategyInfo.color, backgroundColor: `${strategyInfo.color}12` }}>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: strategyInfo.color }} />
                  {strategyInfo.name}
                </div>
              )}
              <div className="text-right">
                <p className="text-xs text-gray-500 uppercase tracking-wide">Potencial usado</p>
                <p className="text-xl font-bold font-mono"
                  style={{ color: usedPool >= totalPool * 0.9 ? "#22c55e" : "#f59e0b" }}>
                  {totalPool > 0 ? Math.round((usedPool / totalPool) * 100) : 0}%
                </p>
              </div>
              <div className="h-12 border-l border-gray-800 mx-2" />
              <button type="button" onClick={() => { setStep("options"); setPlanned(null); }}
                className="text-xs text-gray-500 hover:text-gray-300 border border-gray-700 px-3 py-1.5 rounded-lg transition-colors">
                ← Trocar
              </button>
            </div>

            <div className="space-y-2">
              {ALL_STATS.map(k => {
                const effCap = getEffectiveCap(card, k);
                // stat has no value at all — skip (no data, no estimate)
                if (effCap == null) return (
                  <div key={k} className="flex items-center justify-between px-3 py-2 rounded-lg bg-gray-900/50 border border-gray-800/50 opacity-40">
                    <span className="text-sm text-gray-600">{STAT_LABELS[k].long}</span>
                    <span className="font-mono text-sm text-gray-700">—</span>
                  </div>
                );
                return (
                  <GrowthSlider
                    key={k}
                    stat={k}
                    currentVal={getCurrent(card, k)}
                    maxCap={effCap}
                    plannedVal={planned[k]}
                    isProtected={protected_.includes(k)}
                    isPriority={priority.includes(k)}
                    isEstimated={isEstimatedCap(card, k)}
                    poolUsed={usedPool}
                    totalPool={totalPool}
                    onManualChange={val => manualChange(k, val)}
                  />
                );
              })}
            </div>

            {card.skills && card.skills.length > 0 && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                <p className="text-xs text-gray-500 uppercase tracking-wide mb-2">Habilidades da Carta</p>
                <div className="flex flex-wrap gap-1.5">
                  {card.skills.map(skill => (
                    <span key={skill} className="px-2 py-1 bg-gray-800 border border-gray-700 rounded-md text-xs text-gray-300">
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

// ── Main Ficha page ────────────────────────────────────────────────────────
export default function Ficha() {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedPlayer, setSelectedPlayer] = useState<PlayerData | null>(null);
  const [cards, setCards] = useState<PlayerCard[]>([]);
  const [selectedVariant, setSelectedVariant] = useState<string>("Base");
  const [loadingCards, setLoadingCards] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const debouncedSearch = useDebounce(search, 300);

  const { data: searchResults } = useGetPlayers(
    { search: debouncedSearch || undefined, limit: 30 },
    { query: { queryKey: getGetPlayersQueryKey({ search: debouncedSearch || undefined, limit: 30 }) } }
  );

  const loadPlayerCards = useCallback(async (id: number) => {
    setLoadingCards(true);
    setFetchError(null);
    try {
      const [playerRes, cardsRes] = await Promise.all([
        fetch(api(`/players/${id}`)),
        fetch(api(`/players/${id}/cards`)),
      ]);

      if (!playerRes.ok) {
        throw new Error(`Jogador não encontrado (${playerRes.status})`);
      }
      if (!cardsRes.ok) {
        throw new Error(`Cartas não encontradas (${cardsRes.status})`);
      }

      const playerData = await playerRes.json() as PlayerData;
      const cardsData = await cardsRes.json() as { cards: PlayerCard[] };

      const fetchedCards = cardsData.cards ?? [];
      setSelectedPlayer(playerData);
      setCards(fetchedCards);

      const hasBase = fetchedCards.some(c => c.variant === "Base");
      setSelectedVariant(hasBase ? "Base" : (fetchedCards[0]?.variant ?? "Base"));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao carregar dados";
      console.error("[Ficha] loadPlayerCards failed:", err);
      setFetchError(msg);
      setSelectedPlayer(null);
      setCards([]);
    } finally {
      setLoadingCards(false);
    }
  }, []);

  function selectPlayer(id: number) {
    setSelectedId(id);
    setCards([]);
    setSelectedPlayer(null);
    setFetchError(null);
    void loadPlayerCards(id);
  }

  const activeCard = cards.find(c => c.variant === selectedVariant) ?? cards[0] ?? null;
  const showDetail = selectedPlayer !== null;

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5" style={{ minHeight: 'calc(100vh - 2rem)' }}>
      <div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white mb-1">Ficha Personalizada</h1>
        <p className="text-gray-500 text-sm">Selecione um jogador, escolha a carta e planeje o crescimento ideal.</p>
      </div>

      <div className="flex flex-col md:flex-row gap-4 md:gap-6 flex-1 min-h-0">
        {/* ── Left panel: player search ─────────────────────────────────── */}
        <div className="w-full md:w-72 flex flex-col gap-3 flex-shrink-0">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
            <Input
              placeholder="Buscar jogador…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9 bg-gray-900 border-gray-700"
            />
          </div>
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-y-auto"
            style={{ maxHeight: '60vh', minHeight: '200px' }}>
            <div className="p-2 space-y-1">
              {searchResults?.players?.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPlayer(p.id)}
                  className={`w-full text-left p-3 rounded-lg flex items-center justify-between transition-colors border ${
                    selectedId === p.id
                      ? "bg-green-500/10 border-green-500/40 text-white"
                      : "hover:bg-gray-800 text-gray-400 hover:text-white border-transparent"
                  }`}>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-sm truncate">{p.name}</div>
                    <div className="text-xs opacity-60 truncate">{p.club}</div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                    <span className="text-[10px] font-bold">{p.position}</span>
                    <span className={`font-mono font-bold text-sm ${selectedId === p.id ? "text-green-400" : ""}`}>
                      {p.overall}
                    </span>
                  </div>
                </button>
              ))}
              {searchResults?.players?.length === 0 && (
                <div className="p-4 text-center text-sm text-gray-500">Nenhum resultado.</div>
              )}
              {!searchResults && (
                <div className="p-4 text-center text-sm text-gray-600">Carregando…</div>
              )}
            </div>
          </div>
          {debouncedSearch && searchResults?.total != null && (
            <p className="text-xs text-gray-600 text-center">
              Mostrando 30 de {searchResults.total} resultados
            </p>
          )}
        </div>

        {/* ── Right panel: card + planner ───────────────────────────────── */}
        <div className="flex-1 bg-gray-900 border border-gray-800 rounded-xl overflow-y-auto">
          {loadingCards ? (
            <div className="h-full min-h-[300px] flex items-center justify-center">
              <div className="animate-spin w-8 h-8 border-4 border-green-500 border-t-transparent rounded-full" />
            </div>
          ) : fetchError ? (
            <div className="h-full min-h-[300px] flex items-center justify-center flex-col gap-3 text-center px-6">
              <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center text-red-400 text-xl">!</div>
              <p className="text-red-400 font-medium text-sm">{fetchError}</p>
              <button type="button" onClick={() => selectedId && void loadPlayerCards(selectedId)}
                className="text-xs text-gray-400 hover:text-white border border-gray-700 px-3 py-1.5 rounded-lg transition-colors">
                Tentar novamente
              </button>
            </div>
          ) : showDetail && activeCard ? (
            <div className="p-4 md:p-6 max-w-3xl mx-auto">
              {/* ── Player header with ApoloCard visual ─────────────────── */}
              <div className="flex flex-col sm:flex-row items-start gap-4 md:gap-6 mb-5">

                {/* ApoloCard visual preview */}
                <div className="flex-shrink-0 w-full sm:w-48">
                  <ApoloCard
                    name={selectedPlayer!.name}
                    club={selectedPlayer!.club}
                    position={selectedPlayer!.position}
                    overall={activeCard.overall ?? selectedPlayer!.overall ?? 0}
                    nationality={selectedPlayer!.nationality}
                    variant={activeCard.variant}
                    pace={activeCard.pace}
                    shooting={activeCard.shooting}
                    passing={activeCard.passing}
                    dribbling={activeCard.dribbling}
                    defending={activeCard.defending}
                    physical={activeCard.physical}
                    skills={activeCard.skills}
                    growthType={activeCard.growthType}
                  />
                  {/* Age + nationality metadata below the card */}
                  <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
                    <div className="bg-gray-800 rounded-lg p-2 text-center">
                      <div className="text-gray-600 uppercase text-[9px] mb-0.5">Idade</div>
                      <div className="font-bold text-white">{selectedPlayer!.age ?? "—"}</div>
                    </div>
                    <div className="bg-gray-800 rounded-lg p-2 text-center">
                      <div className="text-gray-600 uppercase text-[9px] mb-0.5">Nação</div>
                      <div className="font-bold text-white truncate text-[10px]">{selectedPlayer!.nationality ?? "—"}</div>
                    </div>
                  </div>
                </div>

                <div className="flex-1 min-w-0 w-full">
                  {/* Variant tabs */}
                  {cards.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 mb-4">
                      {cards.map(c => (
                        <button key={c.variant} type="button"
                          onClick={() => setSelectedVariant(c.variant)}
                          className="px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors"
                          style={selectedVariant === c.variant
                            ? { borderColor: VARIANT_COLORS[c.variant] ?? "#6b7280",
                                backgroundColor: `${VARIANT_COLORS[c.variant] ?? "#6b7280"}20`,
                                color: VARIANT_COLORS[c.variant] ?? "#6b7280" }
                            : { borderColor: "#374151", color: "#6b7280" }}>
                          {c.variant}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Variant label when single card */}
                  {cards.length === 1 && (
                    <div className="mb-3">
                      <span className="text-xs font-bold px-2 py-1 rounded-md border"
                        style={{
                          borderColor: VARIANT_COLORS[activeCard.variant] ?? "#6b7280",
                          color: VARIANT_COLORS[activeCard.variant] ?? "#6b7280",
                          backgroundColor: `${VARIANT_COLORS[activeCard.variant] ?? "#6b7280"}15`,
                        }}>
                        {activeCard.variant}
                      </span>
                    </div>
                  )}

                  {/* Current stats */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                    {ALL_STATS.map(k => (
                      <StatBar key={k} label={STAT_LABELS[k].long} value={getCurrent(activeCard, k)} />
                    ))}
                  </div>
                </div>
              </div>

              {/* Growth Planner — works on any card with stats (uses estimated caps when real ones are absent) */}
              {cardHasAnyStats(activeCard) ? (
                <GrowthPlanner key={`${activeCard.id}-${activeCard.variant}`} card={activeCard} />
              ) : (
                <div className="mt-4 text-center py-8 border border-dashed border-gray-800 rounded-xl text-gray-600 text-sm">
                  <p>Esta carta ainda não tem atributos cadastrados.</p>
                </div>
              )}
            </div>
          ) : showDetail && cards.length === 0 && !loadingCards ? (
            <div className="h-full min-h-[300px] flex items-center justify-center text-gray-500 text-sm flex-col gap-2">
              <p>Nenhuma carta encontrada para este jogador.</p>
            </div>
          ) : selectedId && !showDetail ? (
            <div className="h-full min-h-[300px] flex items-center justify-center text-gray-500 text-sm">
              Carregando dados…
            </div>
          ) : (
            <div className="h-full min-h-[300px] flex items-center justify-center flex-col gap-4 text-gray-600">
              <div className="w-16 h-16 rounded-full bg-gray-800 flex items-center justify-center">
                <Search className="w-8 h-8 opacity-40" />
              </div>
              <div className="text-center">
                <p className="font-medium text-gray-500">Selecione um jogador</p>
                <p className="text-sm mt-1">Clique em qualquer jogador da lista para ver a ficha.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

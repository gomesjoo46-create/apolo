/**
 * ApoloCard — universal visual player card for APOLO GAMES.
 * Design concept: "Signal Badge" — dark analytics card with variant-tinted accent.
 * Original design, not derived from any game or app.
 */
import React, { useState, useMemo } from "react";
import { ChevronDown, ChevronUp, Star } from "lucide-react";
import type { Player } from "@workspace/api-client-react";

// ── Variant config ────────────────────────────────────────────────────────────
export const APOLO_VARIANTS: Record<string, {
  color: string;
  label: string;
  glow: boolean;
  darkBg?: boolean;  // Lenda: near-black card bg
}> = {
  "Base":                 { color: "#9ca3af", label: "BASE",    glow: false },
  "Destaque":             { color: "#3b82f6", label: "DESTAQUE", glow: false },
  "Big Time":             { color: "#a855f7", label: "BIG TIME", glow: true },
  "Show Time":            { color: "#f97316", label: "SHOW TIME", glow: true },
  "Épico":                { color: "#f59e0b", label: "ÉPICO",   glow: true },
  "Lenda":                { color: "#ef4444", label: "LENDA",   glow: true, darkBg: true },
  "Contrato Selecionado": { color: "#22c55e", label: "CONTRATO SEL.", glow: true },
};

const FALLBACK_CFG = APOLO_VARIANTS["Base"];

// ── Stat helpers ──────────────────────────────────────────────────────────────
const STAT_DEFS = [
  { key: "pace",      abr: "PAC", label: "Ritmo" },
  { key: "shooting",  abr: "SHO", label: "Finalização" },
  { key: "passing",   abr: "PAS", label: "Passe" },
  { key: "dribbling", abr: "DRI", label: "Drible" },
  { key: "defending", abr: "DEF", label: "Defesa" },
  { key: "physical",  abr: "PHY", label: "Físico" },
] as const;

function statColor(v: number): string {
  if (v >= 90) return "#f59e0b";
  if (v >= 80) return "#22c55e";
  if (v >= 70) return "#3b82f6";
  if (v >= 60) return "#9ca3af";
  return "#6b7280";
}

// ── Avatar helpers ────────────────────────────────────────────────────────────
function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "??";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// ── Flag map ──────────────────────────────────────────────────────────────────
const FLAG_MAP: Record<string, string> = {
  "Argentina": "🇦🇷", "Brazil": "🇧🇷", "France": "🇫🇷",
  "Germany": "🇩🇪", "Spain": "🇪🇸", "Portugal": "🇵🇹",
  "England": "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "Italy": "🇮🇹", "Netherlands": "🇳🇱",
  "Belgium": "🇧🇪", "Croatia": "🇭🇷", "Uruguay": "🇺🇾",
  "Colombia": "🇨🇴", "Mexico": "🇲🇽", "Morocco": "🇲🇦",
  "Senegal": "🇸🇳", "Japan": "🇯🇵", "South Korea": "🇰🇷",
  "United States": "🇺🇸", "USA": "🇺🇸", "Serbia": "🇷🇸",
  "Poland": "🇵🇱", "Denmark": "🇩🇰", "Sweden": "🇸🇪",
  "Norway": "🇳🇴", "Switzerland": "🇨🇭", "Austria": "🇦🇹",
  "Ghana": "🇬🇭", "Nigeria": "🇳🇬", "Ivory Coast": "🇨🇮",
  "Côte d'Ivoire": "🇨🇮", "Cameroon": "🇨🇲", "Egypt": "🇪🇬",
  "Algeria": "🇩🇿", "Tunisia": "🇹🇳", "Australia": "🇦🇺",
  "Canada": "🇨🇦", "Chile": "🇨🇱", "Ecuador": "🇪🇨",
  "Paraguay": "🇵🇾", "Venezuela": "🇻🇪", "Peru": "🇵🇪",
  "Scotland": "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "Wales": "🏴󠁧󠁢󠁷󠁬󠁳󠁿", "Ireland": "🇮🇪",
  "Ukraine": "🇺🇦", "Turkey": "🇹🇷", "Slovenia": "🇸🇮",
  "Slovakia": "🇸🇰", "Czech Republic": "🇨🇿", "Romania": "🇷🇴",
  "Hungary": "🇭🇺", "Greece": "🇬🇷", "Bulgaria": "🇧🇬",
  "Finland": "🇫🇮", "Saudi Arabia": "🇸🇦", "China": "🇨🇳",
  "Iran": "🇮🇷", "Costa Rica": "🇨🇷", "Jamaica": "🇯🇲",
  "Mali": "🇲🇱", "Guinea": "🇬🇳", "Burkina Faso": "🇧🇫",
  "Bosnia and Herzegovina": "🇧🇦", "North Macedonia": "🇲🇰",
  "Albania": "🇦🇱", "Montenegro": "🇲🇪", "Belarus": "🇧🇾",
};

function getFlag(nationality?: string | null): string | null {
  if (!nationality) return null;
  return FLAG_MAP[nationality] ?? null;
}

function starsCount(overall: number, skills?: string[] | null): number {
  if (skills && skills.length > 0) return Math.min(5, skills.length);
  if (overall >= 93) return 5;
  if (overall >= 88) return 4;
  if (overall >= 83) return 3;
  if (overall >= 78) return 2;
  return 1;
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Stars({ count, color }: { count: number; color: string }) {
  return (
    <div className="flex items-center gap-0.5">
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          className="w-2.5 h-2.5"
          style={{ fill: i < count ? color : "transparent", color: i < count ? color : "#374151" }}
        />
      ))}
    </div>
  );
}

function ClubBadge({ club, color }: { club: string; color: string }) {
  const abbr = club.split(/\s+/).map(w => w[0]).join("").slice(0, 3).toUpperCase();
  return (
    <span
      className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full text-[6px] font-black border flex-shrink-0"
      style={{ borderColor: `${color}50`, backgroundColor: `${color}15`, color }}
    >
      {abbr}
    </span>
  );
}

function MiniBar({ value, abr }: { value?: number | null; abr: string }) {
  const v = value ?? 0;
  const color = v > 0 ? statColor(v) : "#374151";
  return (
    <div className="flex flex-col items-center gap-0.5">
      <span className="font-mono font-bold text-[11px] leading-none" style={{ color }}>
        {v > 0 ? v : "—"}
      </span>
      <div className="w-full h-[3px] rounded-full bg-gray-800 overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{ width: `${(v / 99) * 100}%`, backgroundColor: color }}
        />
      </div>
      <span className="text-[8px] text-gray-600 font-semibold tracking-wide leading-none">{abr}</span>
    </div>
  );
}

function FullBar({ label, value }: { label: string; value?: number | null }) {
  const v = value ?? 0;
  const color = v > 0 ? statColor(v) : "#374151";
  return (
    <div className="space-y-1">
      <div className="flex justify-between items-center">
        <span className="text-[11px] text-gray-400 font-medium">{label}</span>
        <span className="font-mono font-bold text-xs" style={{ color }}>
          {v > 0 ? v : "—"}
        </span>
      </div>
      <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${(v / 99) * 100}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

// ── ApoloCard Props ───────────────────────────────────────────────────────────
export interface ApoloCardProps {
  name: string;
  club: string;
  position: string;
  overall: number;
  nationality?: string | null;
  variant?: string;
  pace?: number | null;
  shooting?: number | null;
  passing?: number | null;
  dribbling?: number | null;
  defending?: number | null;
  physical?: number | null;
  skills?: string[] | null;
  growthType?: string | null;
  /** Override click: disables built-in expand and calls this instead */
  onClick?: () => void;
  defaultExpanded?: boolean;
}

// ── Main component ────────────────────────────────────────────────────────────
export function ApoloCard({
  name, club, position, overall, nationality,
  variant = "Base",
  pace, shooting, passing, dribbling, defending, physical,
  skills, growthType,
  onClick, defaultExpanded = false,
}: ApoloCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const cfg = APOLO_VARIANTS[variant] ?? FALLBACK_CFG;
  const { color, glow, darkBg } = cfg;

  const initials = useMemo(() => getInitials(name), [name]);
  const flag = useMemo(() => getFlag(nationality), [nationality]);
  const stars = useMemo(() => starsCount(overall, skills), [overall, skills]);

  function handleClick() {
    if (onClick) { onClick(); return; }
    setExpanded(x => !x);
  }

  const statValues = { pace, shooting, passing, dribbling, defending, physical };

  return (
    <div
      className="relative rounded-xl border overflow-hidden cursor-pointer transition-all duration-200 select-none group"
      style={{
        backgroundColor: darkBg ? "#050508" : "hsl(var(--card))",
        borderColor: `${color}35`,
        boxShadow: glow ? `0 0 20px ${color}14` : undefined,
      }}
      onClick={handleClick}
    >
      {/* ── Left accent bar ─────────────────────────────────────────────── */}
      <div
        className="absolute left-0 top-0 bottom-0 w-[3px]"
        style={{ backgroundColor: color, opacity: 0.9 }}
      />

      <div className="pl-4 pr-3 pt-3 pb-2.5 flex flex-col">

        {/* ── Row 1: Variant + Position + OVR ─────────────────────────── */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-1.5">
            <span
              className="text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded"
              style={{ color, backgroundColor: `${color}18` }}
            >
              {cfg.label}
            </span>
            <span className="text-[8px] font-bold uppercase tracking-wider text-gray-500 bg-white/5 px-1.5 py-0.5 rounded">
              {position}
            </span>
          </div>
          {/* Overall — big, accent-colored */}
          <span
            className="font-mono font-black text-2xl leading-none"
            style={{ color }}
          >
            {overall}
          </span>
        </div>

        {/* ── Row 2: Avatar ───────────────────────────────────────────── */}
        <div className="flex justify-center mb-2">
          <div
            className="relative w-[56px] h-[56px] rounded-full flex items-center justify-center border-2"
            style={{
              background: `radial-gradient(circle at 35% 30%, ${color}28 0%, #0d1117 75%)`,
              borderColor: `${color}35`,
            }}
          >
            <span className="font-black text-base tracking-tight" style={{ color }}>
              {initials}
            </span>
            {/* Inner glow ring for special cards */}
            {glow && (
              <div
                className="absolute inset-0 rounded-full pointer-events-none"
                style={{ boxShadow: `inset 0 0 14px ${color}22` }}
              />
            )}
          </div>
        </div>

        {/* ── Row 3: Flag + Club ──────────────────────────────────────── */}
        <div className="flex items-center justify-center gap-1.5 mb-2">
          {flag && <span className="text-sm leading-none">{flag}</span>}
          <ClubBadge club={club} color={color} />
          <span className="text-[9px] text-gray-500 truncate max-w-[90px] leading-none">{club}</span>
        </div>

        {/* ── Row 4: Stars ────────────────────────────────────────────── */}
        <div className="flex justify-center mb-2">
          <Stars count={stars} color={color} />
        </div>

        {/* ── Row 5: Name ─────────────────────────────────────────────── */}
        <p
          className="text-center font-bold text-white text-sm leading-tight mb-3 truncate px-1"
          title={name}
        >
          {name}
        </p>

        {/* ── Row 6: Mini stat grid ────────────────────────────────────── */}
        <div className="grid grid-cols-6 gap-1 mb-2">
          {STAT_DEFS.map(s => (
            <MiniBar key={s.key} value={statValues[s.key as keyof typeof statValues]} abr={s.abr} />
          ))}
        </div>

        {/* ── Expand toggle ───────────────────────────────────────────── */}
        <div className="flex justify-center mt-1">
          <span className="text-gray-700 group-hover:text-gray-500 transition-colors">
            {expanded
              ? <ChevronUp className="w-3.5 h-3.5" />
              : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </div>

        {/* ── Expanded section ─────────────────────────────────────────── */}
        {expanded && (
          <div
            className="mt-3 pt-3 border-t space-y-2"
            style={{ borderColor: `${color}20` }}
            onClick={e => e.stopPropagation()}
          >
            {STAT_DEFS.map(s => (
              <FullBar
                key={s.key}
                label={s.label}
                value={statValues[s.key as keyof typeof statValues]}
              />
            ))}

            {skills && skills.length > 0 && (
              <div className="pt-1">
                <p className="text-[8px] text-gray-600 uppercase tracking-widest mb-1.5">
                  Habilidades
                </p>
                <div className="flex flex-wrap gap-1">
                  {skills.map(sk => (
                    <span
                      key={sk}
                      className="text-[9px] px-1.5 py-0.5 rounded border"
                      style={{
                        borderColor: `${color}30`,
                        backgroundColor: `${color}08`,
                        color: "#9ca3af",
                      }}
                    >
                      {sk}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {growthType && (
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[8px] text-gray-600 uppercase tracking-widest">
                  Crescimento
                </span>
                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor:
                      growthType === "Explosivo" ? "#ef444420"
                      : growthType === "Equilibrado" ? "#3b82f620"
                      : "#6b728020",
                    color:
                      growthType === "Explosivo" ? "#ef4444"
                      : growthType === "Equilibrado" ? "#3b82f6"
                      : "#6b7280",
                  }}
                >
                  ⚡ {growthType}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Convenience wrapper for API Player type ────────────────────────────────────
export function PlayerApoloCard({
  player,
  variant,
  skills,
  growthType,
  onClick,
  defaultExpanded,
}: {
  player: Player;
  variant?: string;
  skills?: string[] | null;
  growthType?: string | null;
  onClick?: () => void;
  defaultExpanded?: boolean;
}) {
  return (
    <ApoloCard
      name={player.name}
      club={player.club}
      position={player.position}
      overall={player.overall}
      nationality={player.nationality}
      variant={variant}
      pace={player.pace}
      shooting={player.shooting}
      passing={player.passing}
      dribbling={player.dribbling}
      defending={player.defending}
      physical={player.physical}
      skills={skills}
      growthType={growthType}
      onClick={onClick}
      defaultExpanded={defaultExpanded}
    />
  );
}

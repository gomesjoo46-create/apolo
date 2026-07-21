/**
 * run-sync-resume.ts — Continua sync das ligas que faltaram.
 * Bundesliga em diante + gera cartas Base no final.
 */

import { db, playersTable, playerCardsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { count } from "drizzle-orm";

const API_BASE = "https://v3.football.api-sports.io";
const SEASON = "2024";

const POSITION_MAP: Record<string, string> = {
  Goalkeeper: "GK",
  Defender: "CB",
  Midfielder: "CM",
  Attacker: "CF",
};

// Só as ligas que NÃO foram concluídas (Bundesliga em diante)
const REMAINING_LEAGUES = [
  { id: 78,  name: "Bundesliga" },
  { id: 61,  name: "Ligue 1" },
  { id: 94,  name: "Liga Portugal" },
  { id: 203, name: "Süper Lig" },
  { id: 88,  name: "Eredivisie" },
  { id: 71,  name: "Brasileirão Série A" },
  { id: 72,  name: "Brasileirão Série B" },
  { id: 98,  name: "J1 League" },
  { id: 99,  name: "J2 League" },
];

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

function log(msg: string) {
  const ts = new Date().toTimeString().slice(0, 8);
  console.log(`[${ts}] ${msg}`);
}

async function apiFetch(path: string) {
  const key = process.env["API_FOOTBALL_KEY"];
  if (!key) throw new Error("API_FOOTBALL_KEY não definida");
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "x-apisports-key": key },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${path}`);
  const data = await res.json() as {
    errors: Record<string, string> | string[];
    results: number;
    response: unknown[];
  };
  const errs = data.errors;
  const hasErrors = Array.isArray(errs)
    ? errs.length > 0
    : errs && typeof errs === "object" && Object.keys(errs).length > 0;
  if (hasErrors) {
    const msg = Array.isArray(errs)
      ? errs.join("; ")
      : Object.entries(errs as Record<string, string>).map(([k, v]) => `${k}: ${v}`).join("; ");
    throw new Error(`API-Football: ${msg}`);
  }
  return data;
}

async function syncTeam(teamId: number, teamName: string): Promise<number> {
  const data = await apiFetch(`/players/squads?team=${teamId}`);
  const squads = data.response as Array<{
    players: Array<{ id: number; name: string; age: number; number: number; position: string }>;
  }>;
  const squad = squads[0]?.players ?? [];
  for (const p of squad) {
    await db
      .insert(playersTable)
      .values({
        name: p.name,
        club: teamName,
        position: POSITION_MAP[p.position] ?? p.position ?? "CM",
        nationality: null,
        jerseyNumber: p.number ?? null,
        age: p.age ?? null,
        externalId: String(p.id),
        apiTeamId: teamId,
        syncedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: playersTable.externalId,
        set: {
          name: p.name,
          club: teamName,
          position: POSITION_MAP[p.position] ?? p.position ?? "CM",
          jerseyNumber: p.number ?? null,
          age: p.age ?? null,
          apiTeamId: teamId,
          syncedAt: new Date(),
        },
      });
  }
  return squad.length;
}

function estimateOverall(playerId: number, club: string, position: string): number {
  const seed = (playerId + club + position).split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  return 60 + (seed % 30);
}

async function generateBaseCards(): Promise<number> {
  const existingRows = await db
    .select({ playerId: playerCardsTable.playerId })
    .from(playerCardsTable)
    .where(eq(playerCardsTable.variant, "Base"));
  const existingIds = new Set(existingRows.map(r => r.playerId));

  const allPlayers = await db
    .select({ id: playersTable.id, club: playersTable.club, position: playersTable.position })
    .from(playersTable);

  const toGenerate = allPlayers.filter(p => !existingIds.has(p.id));
  if (!toGenerate.length) return 0;

  const BATCH = 500;
  let generated = 0;
  for (let i = 0; i < toGenerate.length; i += BATCH) {
    const batch = toGenerate.slice(i, i + BATCH);
    await db.insert(playerCardsTable).values(
      batch.map(p => ({
        playerId: p.id,
        variant: "Base" as const,
        overall: estimateOverall(p.id, p.club ?? "", p.position ?? ""),
        source: "generated" as const,
      }))
    ).onConflictDoNothing();
    generated += batch.length;
  }
  return generated;
}

// ── main ─────────────────────────────────────────────────────────────────────

log("Retomando sync — ligas restantes");

let totalTeams = 0;
let totalPlayers = 0;
let errors = 0;

for (const league of REMAINING_LEAGUES) {
  log(`\nLiga: ${league.name} (id=${league.id})`);
  let teamsData;
  try {
    teamsData = await apiFetch(`/teams?league=${league.id}&season=${SEASON}`);
    await sleep(1200);
  } catch (e) {
    errors++;
    log(`  ✗ Erro: ${e instanceof Error ? e.message : String(e)}`);
    continue;
  }

  const teams = (teamsData.response as Array<{ team: { id: number; name: string } }>)
    .map(r => ({ id: r.team.id, name: r.team.name }));

  log(`  ${teams.length} times`);

  for (const team of teams) {
    try {
      const n = await syncTeam(team.id, team.name);
      totalPlayers += n;
      totalTeams++;
      process.stdout.write(`  ✓ ${team.name}: ${n}    \r`);
    } catch (e) {
      errors++;
      log(`  ✗ ${team.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
    await sleep(1200);
  }
  process.stdout.write("\n");
  log(`  Liga concluída.`);
}

log(`\n✅ Sync concluído: ${totalTeams} times, ${totalPlayers} jogadores upserted, ${errors} erros`);

log("\nGerando cartas Base para novos jogadores...");
const generated = await generateBaseCards();
log(`✅ ${generated} cartas Base geradas`);

const [pc] = await db.select({ n: count() }).from(playersTable);
const [cc] = await db.select({ n: count() }).from(playerCardsTable);
log(`\n📊 Total final: ${pc?.n ?? 0} jogadores | ${cc?.n ?? 0} cartas Base`);

process.exit(0);

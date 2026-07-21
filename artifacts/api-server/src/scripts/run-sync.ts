/**
 * run-sync.ts — Re-sincroniza todos os times das ligas via API-Football.
 * Uso: pnpm --filter @workspace/api-server run sync
 */

import { db, playersTable, playerCardsTable } from "@workspace/db";

const API_BASE = "https://v3.football.api-sports.io";
const SEASON = "2024";

const POSITION_MAP: Record<string, string> = {
  Goalkeeper: "GK",
  Defender: "CB",
  Midfielder: "CM",
  Attacker: "CF",
};

const LEAGUES = [
  { id: 39,  name: "Premier League" },
  { id: 140, name: "La Liga" },
  { id: 135, name: "Serie A" },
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

const PRIORITY_CLUBS = [
  { id: 42,  name: "Arsenal FC" },
  { id: 529, name: "FC Barcelona" },
  { id: 33,  name: "Manchester United" },
  { id: 489, name: "AC Milan" },
  { id: 505, name: "Inter Milan" },
  { id: 165, name: "Borussia Dortmund" },
  { id: 492, name: "Atalanta" },
];

// ── helpers ──────────────────────────────────────────────────────────────────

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
  if (!res.ok) throw new Error(`API-Football HTTP ${res.status}: ${path}`);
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

// ── sync one team ────────────────────────────────────────────────────────────

async function syncTeam(teamId: number, teamName: string): Promise<number> {
  const data = await apiFetch(`/players/squads?team=${teamId}`);
  const squads = data.response as Array<{
    team: { id: number; name: string };
    players: Array<{ id: number; name: string; age: number; number: number; position: string }>;
  }>;
  const squad = squads[0]?.players ?? [];

  for (const p of squad) {
    const position = POSITION_MAP[p.position] ?? p.position ?? "CM";
    const externalId = String(p.id);
    await db
      .insert(playersTable)
      .values({
        name: p.name,
        club: teamName,
        position,
        nationality: null,
        jerseyNumber: p.number ?? null,
        age: p.age ?? null,
        externalId,
        apiTeamId: teamId,
        syncedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: playersTable.externalId,
        set: {
          name: p.name,
          club: teamName,
          position,
          jerseyNumber: p.number ?? null,
          age: p.age ?? null,
          apiTeamId: teamId,
          syncedAt: new Date(),
        },
      });
  }
  return squad.length;
}

// ── generate missing Base cards ──────────────────────────────────────────────

function estimateOverall(club: string, position: string): number {
  const seed = (club + position).split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  return 60 + (seed % 30); // 60–89
}

async function generateBaseCards(): Promise<number> {
  const { eq } = await import("drizzle-orm");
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
    const rows = batch.map(p => ({
      playerId: p.id,
      variant: "Base" as const,
      overall: estimateOverall(p.club ?? "", p.position ?? ""),
      source: "generated" as const,
    }));
    await db.insert(playerCardsTable).values(rows).onConflictDoNothing();
    generated += rows.length;
  }
  return generated;
}

// ── main ─────────────────────────────────────────────────────────────────────

log("═══════════════════════════════════════════════");
log("  API-Football sync — APOLO GAMES");
log("═══════════════════════════════════════════════");

let totalTeams = 0;
let totalPlayers = 0;
let errors = 0;

// 1. Sync priority clubs first
log(`\nPriority clubs (${PRIORITY_CLUBS.length}):`);
for (const club of PRIORITY_CLUBS) {
  try {
    const n = await syncTeam(club.id, club.name);
    totalPlayers += n;
    totalTeams++;
    process.stdout.write(`  ✓ ${club.name}: ${n} jogadores\n`);
  } catch (e) {
    errors++;
    log(`  ✗ ${club.name}: ${e instanceof Error ? e.message : String(e)}`);
  }
  await sleep(1200);
}

// 2. Sync all leagues
for (const league of LEAGUES) {
  log(`\nLiga: ${league.name} (id=${league.id})`);
  let teamsData;
  try {
    teamsData = await apiFetch(`/teams?league=${league.id}&season=${SEASON}`);
    await sleep(1200);
  } catch (e) {
    errors++;
    log(`  ✗ Erro ao buscar times: ${e instanceof Error ? e.message : String(e)}`);
    continue;
  }

  const teams = (teamsData.response as Array<{ team: { id: number; name: string } }>)
    .map(r => ({ id: r.team.id, name: r.team.name }));

  log(`  ${teams.length} times encontrados`);

  for (const team of teams) {
    try {
      const n = await syncTeam(team.id, team.name);
      totalPlayers += n;
      totalTeams++;
      process.stdout.write(`  ✓ ${team.name}: ${n} jogadores    \r`);
    } catch (e) {
      errors++;
      process.stdout.write(`  ✗ ${team.name}: erro    \n`);
    }
    await sleep(1200);
  }
  process.stdout.write("\n");
}

log(`\n✅ Sync concluído: ${totalTeams} times, ${totalPlayers} jogadores upserted, ${errors} erros`);

// 3. Generate Base cards for new players
log("\nGerando cartas Base para jogadores sem carta...");
const generated = await generateBaseCards();
log(`✅ ${generated} cartas Base geradas`);

// 4. Final counts
const { count } = await import("drizzle-orm");
const [playerCount] = await db.select({ players: count() }).from(playersTable);
const [cardCount] = await db.select({ cards: count() }).from(playerCardsTable);
const players = playerCount?.players ?? 0;
const cards = cardCount?.cards ?? 0;
log(`\n📊 Estado final: ${players} jogadores | ${cards} cartas Base`);

process.exit(0);

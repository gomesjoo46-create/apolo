import { Router } from "express";
import { eq, like, and, desc, count, sql } from "drizzle-orm";
import { db, playersTable, playerCardsTable, CARD_VARIANTS } from "@workspace/db";

const router = Router();

// ── Admin auth middleware ──────────────────────────────────────────────────
// All /api/admin/* routes require the X-Admin-Key header matching ADMIN_KEY.
router.use("/admin", (req, res, next): void => {
  const adminKey = process.env["ADMIN_KEY"];
  if (!adminKey) {
    res.status(503).json({ error: "ADMIN_KEY not configured on the server" });
    return;
  }
  const provided = req.headers["x-admin-key"];
  if (!provided || provided !== adminKey) {
    res.status(401).json({ error: "Unauthorized — invalid or missing X-Admin-Key" });
    return;
  }
  next();
});

const API_FOOTBALL_BASE = "https://v3.football.api-sports.io";
const SEASON = "2024";

// Maps API-Football generic positions → eFootball abbreviations
const POSITION_MAP: Record<string, string> = {
  Goalkeeper: "GK",
  Defender: "CB",
  Midfielder: "CM",
  Attacker: "CF",
};

// Licensed priority clubs (always available to sync individually)
export const PRIORITY_CLUBS = [
  { id: 42, name: "Arsenal FC" },
  { id: 529, name: "FC Barcelona" },
  { id: 33, name: "Manchester United" },
  { id: 489, name: "AC Milan" },
  { id: 505, name: "Inter Milan" },
  { id: 165, name: "Borussia Dortmund" },
  { id: 492, name: "Atalanta" },
];

// Leagues to sync
export const LEAGUES = [
  { id: 39, name: "Premier League" },
  { id: 140, name: "La Liga" },
  { id: 135, name: "Serie A" },
  { id: 61, name: "Ligue 1" },
  { id: 94, name: "Liga Portugal" },
  { id: 203, name: "Süper Lig" },
  { id: 88, name: "Eredivisie" },
  { id: 71, name: "Brasileirão Série A" },
  { id: 72, name: "Brasileirão Série B" },
  { id: 98, name: "J1 League" },
  { id: 99, name: "J2 League" },
];

async function apiFetch(path: string) {
  const key = process.env["API_FOOTBALL_KEY"];
  if (!key) throw new Error("API_FOOTBALL_KEY not set");
  const res = await fetch(`${API_FOOTBALL_BASE}${path}`, {
    headers: { "x-apisports-key": key },
  });
  if (!res.ok) throw new Error(`API-Football ${res.status}: ${path}`);
  return res.json() as Promise<{ errors: unknown; response: unknown[] }>;
}

// POST /api/admin/sync/squad — sync one team's squad
// body: { teamId: number, teamName: string }
router.post("/admin/sync/squad", async (req, res): Promise<void> => {
  const teamId = Number(req.body?.teamId);
  const teamName = String(req.body?.teamName ?? "");

  if (!teamId || !teamName) {
    res.status(400).json({ error: "teamId and teamName required" });
    return;
  }

  let data: Awaited<ReturnType<typeof apiFetch>>;
  try {
    data = await apiFetch(`/players/squads?team=${teamId}`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(502).json({ error: `API-Football error: ${msg}` });
    return;
  }

  const squads = data.response as Array<{
    team: { id: number; name: string };
    players: Array<{ id: number; name: string; age: number; number: number; position: string }>;
  }>;

  const squad = squads[0]?.players ?? [];
  let upserted = 0;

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

    upserted++;
  }

  res.json({ teamId, teamName, upserted, total: squad.length });
});

// POST /api/admin/sync/league-teams — get team list for a league (1 API call)
// body: { leagueId: number }
router.post("/admin/sync/league-teams", async (req, res): Promise<void> => {
  const leagueId = Number(req.body?.leagueId);
  if (!leagueId) { res.status(400).json({ error: "leagueId required" }); return; }

  let data: Awaited<ReturnType<typeof apiFetch>>;
  try {
    data = await apiFetch(`/teams?league=${leagueId}&season=${SEASON}`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(502).json({ error: `API-Football error: ${msg}` });
    return;
  }

  const teams = (data.response as Array<{ team: { id: number; name: string } }>)
    .map(r => ({ id: r.team.id, name: r.team.name }));

  res.json({ leagueId, teams });
});

// GET /api/admin/meta — returns priority clubs and leagues lists
router.get("/admin/meta", (_req, res): void => {
  res.json({ priorityClubs: PRIORITY_CLUBS, leagues: LEAGUES });
});

// GET /api/admin/players — searchable player list with card counts
router.get("/admin/players", async (req, res): Promise<void> => {
  const search = String(req.query["search"] ?? "");
  const page = Math.max(1, Number(req.query["page"] ?? 1));
  const limit = Math.min(100, Number(req.query["limit"] ?? 30));
  const offset = (page - 1) * limit;

  const conditions = search ? [like(playersTable.name, `%${search}%`)] : [];

  const rows = await db
    .select({
      id: playersTable.id,
      name: playersTable.name,
      club: playersTable.club,
      position: playersTable.position,
      nationality: playersTable.nationality,
      age: playersTable.age,
      jerseyNumber: playersTable.jerseyNumber,
      externalId: playersTable.externalId,
      syncedAt: playersTable.syncedAt,
      cardCount: count(playerCardsTable.id),
    })
    .from(playersTable)
    .leftJoin(playerCardsTable, eq(playerCardsTable.playerId, playersTable.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .groupBy(playersTable.id)
    .orderBy(playersTable.name)
    .limit(limit)
    .offset(offset);

  const [{ total }] = await db
    .select({ total: count() })
    .from(playersTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined);

  res.json({ players: rows, total, page, limit });
});

// GET /api/admin/players/:id/cards — get player with all card variants
router.get("/admin/players/:id/cards", async (req, res): Promise<void> => {
  const playerId = parseInt(req.params.id ?? "", 10);
  if (isNaN(playerId)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [player] = await db
    .select()
    .from(playersTable)
    .where(eq(playersTable.id, playerId));

  if (!player) { res.status(404).json({ error: "Player not found" }); return; }

  const cards = await db
    .select()
    .from(playerCardsTable)
    .where(eq(playerCardsTable.playerId, playerId))
    .orderBy(desc(playerCardsTable.overall));

  res.json({ player, cards, availableVariants: CARD_VARIANTS });
});

// POST /api/admin/player-cards — create a new card variant
router.post("/admin/player-cards", async (req, res): Promise<void> => {
  const { playerId, variant, overall, pace, shooting, passing, dribbling, defending, physical } = req.body ?? {};

  if (!playerId || !variant) {
    res.status(400).json({ error: "playerId and variant are required" });
    return;
  }

  if (!(CARD_VARIANTS as readonly string[]).includes(variant)) {
    res.status(400).json({ error: `variant must be one of: ${CARD_VARIANTS.join(", ")}` });
    return;
  }

  try {
    const [card] = await db
      .insert(playerCardsTable)
      .values({
        playerId: Number(playerId),
        variant,
        overall: overall != null ? Number(overall) : null,
        pace: pace != null ? Number(pace) : null,
        shooting: shooting != null ? Number(shooting) : null,
        passing: passing != null ? Number(passing) : null,
        dribbling: dribbling != null ? Number(dribbling) : null,
        defending: defending != null ? Number(defending) : null,
        physical: physical != null ? Number(physical) : null,
      })
      .returning();

    res.status(201).json(card);
  } catch (e: unknown) {
    if (e instanceof Error && e.message.includes("unique")) {
      res.status(409).json({ error: `This player already has a '${variant}' card` });
    } else {
      res.status(500).json({ error: "Failed to create card" });
    }
  }
});

// PUT /api/admin/player-cards/:id — update a card variant's stats
router.put("/admin/player-cards/:id", async (req, res): Promise<void> => {
  const cardId = parseInt(req.params.id ?? "", 10);
  if (isNaN(cardId)) { res.status(400).json({ error: "Invalid id" }); return; }

  const { overall, pace, shooting, passing, dribbling, defending, physical } = req.body ?? {};

  const [card] = await db
    .update(playerCardsTable)
    .set({
      overall: overall != null ? Number(overall) : null,
      pace: pace != null ? Number(pace) : null,
      shooting: shooting != null ? Number(shooting) : null,
      passing: passing != null ? Number(passing) : null,
      dribbling: dribbling != null ? Number(dribbling) : null,
      defending: defending != null ? Number(defending) : null,
      physical: physical != null ? Number(physical) : null,
      updatedAt: new Date(),
    })
    .where(eq(playerCardsTable.id, cardId))
    .returning();

  if (!card) { res.status(404).json({ error: "Card not found" }); return; }
  res.json(card);
});

// DELETE /api/admin/player-cards/:id — remove a card variant
router.delete("/admin/player-cards/:id", async (req, res): Promise<void> => {
  const cardId = parseInt(req.params.id ?? "", 10);
  if (isNaN(cardId)) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(playerCardsTable).where(eq(playerCardsTable.id, cardId));
  res.status(204).send();
});

// GET /api/admin/stats — sync overview
router.get("/admin/stats", async (_req, res): Promise<void> => {
  const [{ totalPlayers }] = await db
    .select({ totalPlayers: count() })
    .from(playersTable);

  const [{ totalCards }] = await db
    .select({ totalCards: count() })
    .from(playerCardsTable);

  const byVariant = await db
    .select({ variant: playerCardsTable.variant, count: count() })
    .from(playerCardsTable)
    .groupBy(playerCardsTable.variant)
    .orderBy(desc(count()));

  const byClub = await db
    .select({ club: playersTable.club, count: sql<number>`count(*)` })
    .from(playersTable)
    .groupBy(playersTable.club)
    .orderBy(desc(sql<number>`count(*)`))
    .limit(20);

  res.json({ totalPlayers, totalCards, byVariant, byClub });
});

export default router;

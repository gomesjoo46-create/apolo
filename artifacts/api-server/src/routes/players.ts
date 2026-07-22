import { Router } from "express";
import { eq, like, gte, lte, and, desc, isNotNull, sql, type SQL } from "drizzle-orm";
import { db, playersTable, playerCardsTable, CARD_VARIANTS } from "@workspace/db";
import {
  GetPlayersQueryParams,
  GetPlayerParams,
  DeletePlayerParams,
} from "@workspace/api-zod";

const router = Router();

// Shared base SELECT that LEFT JOINs with player_cards (Base variant)
// Returns same shape as before so existing frontend hooks continue to work
const baseSelect = {
  id: playersTable.id,
  name: playersTable.name,
  club: playersTable.club,
  position: playersTable.position,
  nationality: playersTable.nationality,
  age: playersTable.age,
  jerseyNumber: playersTable.jerseyNumber,
  overall: playerCardsTable.overall,
  pace: playerCardsTable.pace,
  shooting: playerCardsTable.shooting,
  passing: playerCardsTable.passing,
  dribbling: playerCardsTable.dribbling,
  defending: playerCardsTable.defending,
  physical: playerCardsTable.physical,
};

function baseQuery() {
  return db
    .select(baseSelect)
    .from(playersTable)
    .leftJoin(
      playerCardsTable,
      and(
        eq(playerCardsTable.playerId, playersTable.id),
        eq(playerCardsTable.variant, "Base"),
      ),
    );
}

// Only expose players that have a Base card with at least an overall rating.
// This keeps the existing API contract (numeric overall) for all consuming pages.
const HAS_BASE_CARD = isNotNull(playerCardsTable.overall);

router.get("/players/top", async (req, res): Promise<void> => {
  const parsed = GetPlayersQueryParams.safeParse(req.query);
  const limit = parsed.success && parsed.data.limit ? Number(parsed.data.limit) : 10;
  const position = parsed.success ? parsed.data.position : undefined;

  const conditions: SQL[] = [HAS_BASE_CARD];
  if (position) conditions.push(eq(playersTable.position, position));

  const players = await baseQuery()
    .where(and(...conditions))
    .orderBy(desc(playerCardsTable.overall))
    .limit(limit);

  res.json(players);
});

router.get("/players/stats", async (req, res): Promise<void> => {
  const rows = await baseQuery().where(HAS_BASE_CARD);
  const total = await db.select({ id: playersTable.id }).from(playersTable);

  const avg = rows.length > 0
    ? Math.round((rows.reduce((s, p) => s + (p.overall ?? 0), 0) / rows.length) * 10) / 10
    : 0;

  const positionMap: Record<string, number> = {};
  const clubMap: Record<string, number> = {};
  const buckets: Record<string, number> = { "90+": 0, "85-89": 0, "80-84": 0, "75-79": 0, "<75": 0 };

  for (const p of rows) {
    positionMap[p.position] = (positionMap[p.position] ?? 0) + 1;
    clubMap[p.club] = (clubMap[p.club] ?? 0) + 1;
    const ov = p.overall ?? 0;
    if (ov >= 90) buckets["90+"]++;
    else if (ov >= 85) buckets["85-89"]++;
    else if (ov >= 80) buckets["80-84"]++;
    else if (ov >= 75) buckets["75-79"]++;
    else buckets["<75"]++;
  }

  res.json({
    total: total.length,
    ratedTotal: rows.length,
    avgOverall: avg,
    byPosition: Object.entries(positionMap).map(([position, count]) => ({ position, count })).sort((a, b) => b.count - a.count),
    topClubs: Object.entries(clubMap).map(([club, count]) => ({ club, count })).sort((a, b) => b.count - a.count).slice(0, 10),
    overallDistribution: Object.entries(buckets).map(([range, count]) => ({ range, count })),
  });
});

router.post("/players/compare", async (req, res): Promise<void> => {
  const ids: number[] = Array.isArray(req.body?.playerIds) ? req.body.playerIds : [];
  const players = await Promise.all(
    ids.map(id =>
      baseQuery()
        .where(eq(playersTable.id, id))
        .limit(1)
        .then(r => r[0] ?? null)
    )
  );
  res.json(players.filter(Boolean));
});

router.get("/players", async (req, res): Promise<void> => {
  const parsed = GetPlayersQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { position, club, search, minOverall, maxOverall } = parsed.data;
  const page = parsed.data.page ? Number(parsed.data.page) : 1;
  const limit = parsed.data.limit ? Number(parsed.data.limit) : 20;
  const offset = (page - 1) * limit;

  const conditions: SQL[] = [];
  if (position) conditions.push(eq(playersTable.position, position));
  if (club) conditions.push(eq(playersTable.club, club));
  if (search) conditions.push(sql`unaccent(${playersTable.name}) ILIKE unaccent(${'%' + search + '%'})`);
  if (minOverall != null) conditions.push(gte(playerCardsTable.overall, Number(minOverall)));
  if (maxOverall != null) conditions.push(lte(playerCardsTable.overall, Number(maxOverall)));

  // Always require a Base card so the response has numeric overall (contract compat)
  conditions.push(HAS_BASE_CARD);
  const all = await baseQuery()
    .where(and(...conditions))
    .orderBy(desc(playerCardsTable.overall));

  const total = all.length;
  const players = all.slice(offset, offset + limit);

  res.json({ players, total, page, limit });
});

router.get("/players/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id ?? "", 10);
  const paramParsed = GetPlayerParams.safeParse({ id });
  if (!paramParsed.success) { res.status(400).json({ error: "Invalid id" }); return; }

  const player = await baseQuery()
    .where(eq(playersTable.id, paramParsed.data.id))
    .limit(1)
    .then(r => r[0]);

  if (!player) { res.status(404).json({ error: "Not found" }); return; }
  res.json(player);
});

// GET /api/players/:id/cards — all card variants for a player (includes growth data)
router.get("/players/:id/cards", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id ?? "", 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const cards = await db
    .select()
    .from(playerCardsTable)
    .where(eq(playerCardsTable.playerId, id))
    .orderBy(
      // Order by CARD_VARIANTS index so Base comes first
      sql`array_position(ARRAY[${CARD_VARIANTS.map(v => `'${v}'`).join(",")}]::text[], ${playerCardsTable.variant})`
    );

  res.json({ cards });
});

router.delete("/players/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id ?? "", 10);
  const paramParsed = DeletePlayerParams.safeParse({ id });
  if (!paramParsed.success) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(playersTable).where(eq(playersTable.id, paramParsed.data.id));
  res.status(204).send();
});

export default router;

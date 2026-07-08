import { Router } from "express";
import { eq, like, gte, lte, and, desc, type SQL } from "drizzle-orm";
import { db, playersTable } from "@workspace/db";
import {
  GetPlayersQueryParams,
  GetPlayerParams,
  UpdatePlayerParams,
  UpdatePlayerBody,
  DeletePlayerParams,
  CreatePlayerBody,
} from "@workspace/api-zod";

const router = Router();

router.get("/players/top", async (req, res): Promise<void> => {
  const parsed = GetPlayersQueryParams.safeParse(req.query);
  const limit = parsed.success && parsed.data.limit ? Number(parsed.data.limit) : 10;
  const position = parsed.success ? parsed.data.position : undefined;

  const conditions: SQL[] = [];
  if (position) conditions.push(eq(playersTable.position, position));

  const players = await db
    .select()
    .from(playersTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(playersTable.overall))
    .limit(limit);

  res.json(players);
});

router.get("/players/stats", async (req, res): Promise<void> => {
  const allPlayers = await db.select().from(playersTable);
  const total = allPlayers.length;
  const avgOverall = total > 0
    ? Math.round(allPlayers.reduce((s, p) => s + p.overall, 0) / total * 10) / 10
    : 0;

  const positionMap: Record<string, number> = {};
  const clubMap: Record<string, number> = {};
  const buckets: Record<string, number> = { "90+": 0, "85-89": 0, "80-84": 0, "75-79": 0, "<75": 0 };

  for (const p of allPlayers) {
    positionMap[p.position] = (positionMap[p.position] ?? 0) + 1;
    clubMap[p.club] = (clubMap[p.club] ?? 0) + 1;
    if (p.overall >= 90) buckets["90+"]++;
    else if (p.overall >= 85) buckets["85-89"]++;
    else if (p.overall >= 80) buckets["80-84"]++;
    else if (p.overall >= 75) buckets["75-79"]++;
    else buckets["<75"]++;
  }

  const byPosition = Object.entries(positionMap)
    .map(([position, count]) => ({ position, count }))
    .sort((a, b) => b.count - a.count);

  const topClubs = Object.entries(clubMap)
    .map(([club, count]) => ({ club, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const overallDistribution = Object.entries(buckets)
    .map(([range, count]) => ({ range, count }));

  res.json({ total, avgOverall, byPosition, topClubs, overallDistribution });
});

router.post("/players/compare", async (req, res): Promise<void> => {
  const parsed = req.body;
  const ids: number[] = Array.isArray(parsed?.playerIds) ? parsed.playerIds : [];

  const players = await Promise.all(
    ids.map(id => db.select().from(playersTable).where(eq(playersTable.id, id)).limit(1))
  );

  res.json(players.flat());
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
  if (search) conditions.push(like(playersTable.name, `%${search}%`));
  if (minOverall != null) conditions.push(gte(playersTable.overall, Number(minOverall)));
  if (maxOverall != null) conditions.push(lte(playersTable.overall, Number(maxOverall)));

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const all = await db.select().from(playersTable).where(where).orderBy(desc(playersTable.overall));
  const total = all.length;
  const players = all.slice(offset, offset + limit);

  res.json({ players, total, page, limit });
});

router.post("/players", async (req, res): Promise<void> => {
  const parsed = CreatePlayerBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [player] = await db.insert(playersTable).values(parsed.data).returning();
  res.status(201).json(player);
});

router.get("/players/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const paramParsed = GetPlayerParams.safeParse({ id: parseInt(raw, 10) });
  if (!paramParsed.success) { res.status(400).json({ error: "Invalid id" }); return; }

  const [player] = await db.select().from(playersTable).where(eq(playersTable.id, paramParsed.data.id));
  if (!player) { res.status(404).json({ error: "Not found" }); return; }
  res.json(player);
});

router.put("/players/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const paramParsed = UpdatePlayerParams.safeParse({ id: parseInt(raw, 10) });
  const bodyParsed = UpdatePlayerBody.safeParse(req.body);
  if (!paramParsed.success || !bodyParsed.success) {
    res.status(400).json({ error: "Invalid input" }); return;
  }
  const [player] = await db
    .update(playersTable)
    .set(bodyParsed.data)
    .where(eq(playersTable.id, paramParsed.data.id))
    .returning();
  if (!player) { res.status(404).json({ error: "Not found" }); return; }
  res.json(player);
});

router.delete("/players/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const paramParsed = DeletePlayerParams.safeParse({ id: parseInt(raw, 10) });
  if (!paramParsed.success) { res.status(400).json({ error: "Invalid id" }); return; }
  await db.delete(playersTable).where(eq(playersTable.id, paramParsed.data.id));
  res.status(204).send();
});

export default router;

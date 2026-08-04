import { Router } from "express";
import { eq, like, and, desc, count, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { db, playersTable, playerCardsTable, cardSuggestionsTable, managersTable, usersTable, CARD_VARIANTS } from "@workspace/db";
import { status as pesdbStatus, startPhase1, runPhase2Batch, stopScrape } from "../scripts/scrape-pesdb.js";

const router = Router();

// ── Admin auth middleware ──────────────────────────────────────────────────
// All /api/admin/* routes require EITHER:
//   1. X-Admin-Key header matching ADMIN_KEY (dono / chave master), OR
//   2. Authorization: Bearer <JWT> of a user whose role is "admin".
router.use("/admin", async (req, res, next): Promise<void> => {
  const adminKey = process.env["ADMIN_KEY"];

  // 1. Chave master
  const provided = req.headers["x-admin-key"];
  if (adminKey && provided && provided === adminKey) {
    next();
    return;
  }

  // 2. Conta de usuário com papel admin (exige SESSION_SECRET real — sem fallback)
  const sessionSecret = process.env["SESSION_SECRET"];
  const header = req.headers["authorization"];
  if (sessionSecret && header?.startsWith("Bearer ")) {
    try {
      const payload = jwt.verify(header.slice(7), sessionSecret) as {
        userId: number; username: string; role?: string;
      };
      // Revalida o papel no banco a cada requisição — rebaixamento vale na hora
      const [user] = await db
        .select({ role: usersTable.role })
        .from(usersTable)
        .where(eq(usersTable.id, payload.userId));
      if (user?.role === "admin") {
        (req as typeof req & { adminUserId?: number }).adminUserId = payload.userId;
        next();
        return;
      }
    } catch {
      // fall through to 401
    }
  }

  res.status(401).json({ error: "Unauthorized — acesso restrito a administradores" });
  return;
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
  if (!res.ok) throw new Error(`API-Football HTTP ${res.status}: ${path}`);
  const data = await res.json() as { errors: Record<string, string> | string[]; results: number; response: unknown[] };
  // API-Football returns HTTP 200 even for quota/auth errors — check the errors field
  const errs = data.errors;
  const hasErrors = Array.isArray(errs) ? errs.length > 0 : (errs && typeof errs === "object" && Object.keys(errs).length > 0);
  if (hasErrors) {
    const errMsg = Array.isArray(errs) ? errs.join("; ") : Object.entries(errs as Record<string, string>).map(([k, v]) => `${k}: ${v}`).join("; ");
    throw new Error(`API-Football: ${errMsg}`);
  }
  return data;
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
      hasReferenceImage: sql<boolean>`(${playersTable.referenceImage} IS NOT NULL)`,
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

// PUT /api/admin/players/:id/reference-image — salva imagem de referência do jogador
router.put("/admin/players/:id/reference-image", async (req, res): Promise<void> => {
  const playerId = parseInt(req.params.id ?? "", 10);
  if (isNaN(playerId)) { res.status(400).json({ error: "Invalid id" }); return; }

  const { imageBase64 } = req.body as { imageBase64?: string };
  if (!imageBase64 || typeof imageBase64 !== "string") {
    res.status(400).json({ error: "imageBase64 é obrigatório" });
    return;
  }

  await db
    .update(playersTable)
    .set({ referenceImage: imageBase64 })
    .where(eq(playersTable.id, playerId));

  res.json({ success: true });
});

// DELETE /api/admin/players/:id/reference-image — remove imagem de referência
router.delete("/admin/players/:id/reference-image", async (req, res): Promise<void> => {
  const playerId = parseInt(req.params.id ?? "", 10);
  if (isNaN(playerId)) { res.status(400).json({ error: "Invalid id" }); return; }

  await db
    .update(playersTable)
    .set({ referenceImage: null })
    .where(eq(playersTable.id, playerId));

  res.json({ success: true });
});

// POST /api/admin/player-cards — create a new card variant
router.post("/admin/player-cards", async (req, res): Promise<void> => {
  const { playerId, variant, overall, pace, shooting, passing, dribbling, defending, physical, playingStyle } = req.body ?? {};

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
        playingStyle: typeof playingStyle === "string" && playingStyle.trim() ? playingStyle.trim() : null,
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

  const { overall, pace, shooting, passing, dribbling, defending, physical, playingStyle } = req.body ?? {};

  const setValues: Record<string, unknown> = { updatedAt: new Date() };
  if (overall    !== undefined) setValues.overall    = overall    != null ? Number(overall)    : null;
  if (pace       !== undefined) setValues.pace       = pace       != null ? Number(pace)       : null;
  if (shooting   !== undefined) setValues.shooting   = shooting   != null ? Number(shooting)   : null;
  if (passing    !== undefined) setValues.passing    = passing    != null ? Number(passing)    : null;
  if (dribbling  !== undefined) setValues.dribbling  = dribbling  != null ? Number(dribbling)  : null;
  if (defending  !== undefined) setValues.defending  = defending  != null ? Number(defending)  : null;
  if (physical   !== undefined) setValues.physical   = physical   != null ? Number(physical)   : null;
  if (playingStyle !== undefined) {
    setValues.playingStyle = typeof playingStyle === "string" && playingStyle.trim() ? playingStyle.trim() : null;
  }

  const [card] = await db
    .update(playerCardsTable)
    .set(setValues)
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

// ── Estimated Base Card Generation ────────────────────────────────────────
//
// Tiers defined by club name (case-insensitive substring match, first match wins).
// Each tier has an overall range [min, max] and position-based base stats.
// All variation is deterministic — derived from player ID, no Math.random.

const CLUB_TIERS: { names: string[]; ovMin: number; ovMax: number }[] = [
  // Tier S — top licensed clubs
  {
    names: ["barcelona", "manchester united", "ac milan", "inter milan", "arsenal", "borussia dortmund", "atalanta"],
    ovMin: 82, ovMax: 90,
  },
  // Tier A — strong domestic clubs
  {
    names: ["galatasaray", "fenerbahçe", "fenerbahce", "beşiktaş", "besiktas", "trabzonspor", "eyüpspor", "eyupspor"],
    ovMin: 76, ovMax: 83,
  },
  // Tier B — everything else
  {
    names: [],
    ovMin: 65, ovMax: 76,
  },
];

// Base stats by eFootball position code (pace, shooting, passing, dribbling, defending, physical)
const POSITION_BASES: Record<string, [number, number, number, number, number, number]> = {
  GK:  [52, 15, 50, 22, 72, 68],
  CB:  [62, 42, 62, 56, 80, 74],
  LB:  [76, 52, 66, 66, 70, 65],
  RB:  [76, 52, 66, 66, 70, 65],
  CDM: [66, 57, 72, 67, 74, 72],
  CM:  [69, 67, 76, 72, 62, 68],
  CAM: [72, 73, 79, 81, 44, 62],
  LMF: [78, 68, 72, 78, 48, 64],
  RMF: [78, 68, 72, 78, 48, 64],
  LW:  [83, 73, 72, 83, 38, 62],
  RW:  [83, 73, 72, 83, 38, 62],
  SS:  [74, 79, 72, 79, 40, 72],
  CF:  [76, 83, 66, 76, 36, 76],
  ST:  [74, 85, 63, 72, 34, 78],
};
const DEFAULT_BASES: [number, number, number, number, number, number] = [68, 65, 65, 65, 65, 68];

function hash32(n: number): number {
  // Knuth multiplicative hash — deterministic, no Math.random
  return Math.abs(Math.imul(n, -1640531527) >>> 0);
}
function varyBy(playerId: number, statIdx: number, base: number, spread = 5): number {
  const h = hash32(playerId * 31 + statIdx);
  const delta = (h % (spread * 2 + 1)) - spread; // −spread … +spread
  return Math.min(99, Math.max(1, base + delta));
}

function estimateCard(
  playerId: number,
  club: string,
  position: string,
): {
  overall: number; pace: number; shooting: number; passing: number;
  dribbling: number; defending: number; physical: number;
} {
  const clubLower = club.toLowerCase();
  const tier =
    CLUB_TIERS.find(t => t.names.length > 0 && t.names.some(n => clubLower.includes(n))) ??
    CLUB_TIERS[CLUB_TIERS.length - 1]!;

  const range = tier.ovMax - tier.ovMin;
  const overall = tier.ovMin + (hash32(playerId) % (range + 1));

  const bases = POSITION_BASES[position] ?? DEFAULT_BASES;
  // Scale each base stat proportionally to the overall so stronger clubs feel better
  const scale = overall / 80; // 80 = reference "average" overall
  const [p, s, pa, d, def, phy] = bases.map(b => Math.round(b * scale)) as [number, number, number, number, number, number];

  return {
    overall,
    pace:      varyBy(playerId, 1, p),
    shooting:  varyBy(playerId, 2, s),
    passing:   varyBy(playerId, 3, pa),
    dribbling: varyBy(playerId, 4, d),
    defending: varyBy(playerId, 5, def),
    physical:  varyBy(playerId, 6, phy),
  };
}

// POST /api/admin/generate-base-cards
// Inserts estimated Base cards for every player that does not already have one.
// Safe to call multiple times — only processes players without an existing Base card.
router.post("/admin/generate-base-cards", async (_req, res): Promise<void> => {
  // 1. Find players that don't yet have a Base card
  const existing = await db
    .select({ playerId: playerCardsTable.playerId })
    .from(playerCardsTable)
    .where(eq(playerCardsTable.variant, "Base"));

  const existingIds = new Set(existing.map(r => r.playerId));

  const allPlayers = await db
    .select({ id: playersTable.id, club: playersTable.club, position: playersTable.position })
    .from(playersTable);

  const toGenerate = allPlayers.filter(p => !existingIds.has(p.id));

  if (toGenerate.length === 0) {
    res.json({ generated: 0, message: "All players already have a Base card" });
    return;
  }

  // 2. Build insert rows in batches of 500 to avoid oversized queries
  const BATCH = 500;
  let generated = 0;

  for (let i = 0; i < toGenerate.length; i += BATCH) {
    const batch = toGenerate.slice(i, i + BATCH);
    const rows = batch.map(p => ({
      playerId: p.id,
      variant: "Base" as const,
      ...estimateCard(p.id, p.club ?? "", p.position ?? ""),
    }));

    await db.insert(playerCardsTable).values(rows).onConflictDoNothing();
    generated += rows.length;
  }

  res.json({ generated, total: allPlayers.length });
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

// ── Suggestion queue management ────────────────────────────────────────────

// GET /api/admin/suggestions?status=pending|approved|rejected|all
router.get("/admin/suggestions", async (req, res): Promise<void> => {
  const status = (req.query["status"] as string | undefined) ?? "pending";
  const whereClause = status === "all" ? undefined : eq(cardSuggestionsTable.status, status);

  const rows = await db
    .select({
      id: cardSuggestionsTable.id,
      playerId: cardSuggestionsTable.playerId,
      playerName: playersTable.name,
      playerClub: playersTable.club,
      playerPosition: playersTable.position,
      variant: cardSuggestionsTable.variant,
      overall: cardSuggestionsTable.overall,
      pace: cardSuggestionsTable.pace,
      shooting: cardSuggestionsTable.shooting,
      passing: cardSuggestionsTable.passing,
      dribbling: cardSuggestionsTable.dribbling,
      defending: cardSuggestionsTable.defending,
      physical: cardSuggestionsTable.physical,
      growthType: cardSuggestionsTable.growthType,
      maxPace: cardSuggestionsTable.maxPace,
      maxShooting: cardSuggestionsTable.maxShooting,
      maxPassing: cardSuggestionsTable.maxPassing,
      maxDribbling: cardSuggestionsTable.maxDribbling,
      maxDefending: cardSuggestionsTable.maxDefending,
      maxPhysical: cardSuggestionsTable.maxPhysical,
      skills: cardSuggestionsTable.skills,
      screenshotUrl: cardSuggestionsTable.screenshotUrl,
      status: cardSuggestionsTable.status,
      rejectionReason: cardSuggestionsTable.rejectionReason,
      submittedByUsername: cardSuggestionsTable.submittedByUsername,
      createdAt: cardSuggestionsTable.createdAt,
    })
    .from(cardSuggestionsTable)
    .innerJoin(playersTable, eq(cardSuggestionsTable.playerId, playersTable.id))
    .where(whereClause)
    .orderBy(desc(cardSuggestionsTable.createdAt));

  res.json({ suggestions: rows, total: rows.length });
});

// PATCH /api/admin/suggestions/:id/approve — publish the card
router.patch("/admin/suggestions/:id/approve", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] ?? "", 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [suggestion] = await db
    .select()
    .from(cardSuggestionsTable)
    .where(eq(cardSuggestionsTable.id, id));
  if (!suggestion) { res.status(404).json({ error: "Suggestion not found" }); return; }
  if (suggestion.status !== "pending") {
    res.status(409).json({ error: "Suggestion already reviewed" }); return;
  }

  const cardValues = {
    playerId: suggestion.playerId,
    variant: suggestion.variant,
    overall: suggestion.overall,
    pace: suggestion.pace,
    shooting: suggestion.shooting,
    passing: suggestion.passing,
    dribbling: suggestion.dribbling,
    defending: suggestion.defending,
    physical: suggestion.physical,
    growthType: suggestion.growthType,
    maxPace: suggestion.maxPace,
    maxShooting: suggestion.maxShooting,
    maxPassing: suggestion.maxPassing,
    maxDribbling: suggestion.maxDribbling,
    maxDefending: suggestion.maxDefending,
    maxPhysical: suggestion.maxPhysical,
    skills: suggestion.skills,
    source: "community" as const,
  };

  // Upsert the player_card — if variant already exists, overwrite with community data
  await db
    .insert(playerCardsTable)
    .values(cardValues)
    .onConflictDoUpdate({
      target: [playerCardsTable.playerId, playerCardsTable.variant],
      set: { ...cardValues, updatedAt: new Date() },
    });

  // If the suggested variant is NOT Base, ensure this player has a Base card with real stats
  // so they appear in GET /api/players (which requires isNotNull(overall) on the Base card).
  //
  // Three cases:
  //  a) No Base card at all → insert one from suggestion stats
  //  b) Base card exists but overall is null (synced player with no stats yet) → UPDATE with real stats
  //  c) Base card exists with a real overall → leave it alone
  if (suggestion.variant !== "Base") {
    const [existingBase] = await db
      .select({ id: playerCardsTable.id, overall: playerCardsTable.overall })
      .from(playerCardsTable)
      .where(and(
        eq(playerCardsTable.playerId, suggestion.playerId),
        eq(playerCardsTable.variant, "Base"),
      ));

    const baseCardValues = {
      ...cardValues,
      variant: "Base" as const,
      growthType: null,
      maxPace: null, maxShooting: null, maxPassing: null,
      maxDribbling: null, maxDefending: null, maxPhysical: null,
    };

    if (!existingBase) {
      // Case a: brand-new community player — create Base card
      await db.insert(playerCardsTable).values(baseCardValues).onConflictDoNothing();
    } else if (existingBase.overall === null) {
      // Case b: player was synced but Base card has no stats — fill in from the suggestion
      await db.update(playerCardsTable)
        .set({
          overall: suggestion.overall,
          pace: suggestion.pace,
          shooting: suggestion.shooting,
          passing: suggestion.passing,
          dribbling: suggestion.dribbling,
          defending: suggestion.defending,
          physical: suggestion.physical,
          source: "community" as const,
          updatedAt: new Date(),
        })
        .where(eq(playerCardsTable.id, existingBase.id));
    }
    // Case c: Base card with real overall already exists — no action needed
  }

  await db
    .update(cardSuggestionsTable)
    .set({ status: "approved", reviewedAt: new Date(), updatedAt: new Date() })
    .where(eq(cardSuggestionsTable.id, id));

  res.json({ ok: true });
});

// PATCH /api/admin/suggestions/:id/reject
router.patch("/admin/suggestions/:id/reject", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] ?? "", 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const { reason } = (req.body ?? {}) as { reason?: string };

  const [updated] = await db
    .update(cardSuggestionsTable)
    .set({ status: "rejected", rejectionReason: reason ?? null, reviewedAt: new Date(), updatedAt: new Date() })
    .where(eq(cardSuggestionsTable.id, id))
    .returning({ id: cardSuggestionsTable.id });

  if (!updated) { res.status(404).json({ error: "Suggestion not found" }); return; }
  res.json({ ok: true });
});

// ── Manager suggestion admin endpoints ───────────────────────────────────────

// GET /api/admin/manager-suggestions
router.get("/admin/manager-suggestions", async (req, res): Promise<void> => {
  const status = req.query["status"] as string | undefined;
  const result = await db.execute(sql`
    SELECT ms.id, ms.name, ms.nationality, ms.play_style, ms.supported_formations,
           ms.description, ms.screenshot_url, ms.submitted_by_username,
           ms.status, ms.rejection_reason, ms.reviewed_at, ms.created_at
    FROM manager_suggestions ms
    WHERE ${status ? sql`ms.status = ${status}` : sql`1=1`}
    ORDER BY ms.created_at DESC
  `);
  // db.execute returns a pg Result object — extract .rows
  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? [];
  res.json({ suggestions: rows, total: rows.length });
});

// PATCH /api/admin/manager-suggestions/:id/approve — insert into managers table
router.patch("/admin/manager-suggestions/:id/approve", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] ?? "", 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  type MgrRow = { id: number; name: string; nationality: string | null; play_style: string | null; supported_formations: string[] | null; description: string | null; status: string };
  const mgrResult = await db.execute(sql`SELECT * FROM manager_suggestions WHERE id = ${id}`);
  const mgrRows = (Array.isArray(mgrResult) ? mgrResult : (mgrResult as { rows?: unknown[] }).rows ?? []) as MgrRow[];
  const row = mgrRows[0];

  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  if (row.status !== "pending") { res.status(409).json({ error: "Already reviewed" }); return; }

  // Build overrides from request body (admin can correct fields before approving)
  const body = (req.body ?? {}) as {
    name?: string; nationality?: string; playStyle?: string;
    supportedFormations?: string[]; possession?: number; pressing?: number;
    attacking?: number; defending?: number; description?: string;
  };

  await db.insert(managersTable).values({
    name: body.name ?? row.name,
    nationality: body.nationality ?? row.nationality ?? "Desconhecida",
    playStyle: body.playStyle ?? row.play_style ?? "Desconhecido",
    supportedFormations: body.supportedFormations ?? row.supported_formations ?? [],
    possession: body.possession ?? null,
    pressing: body.pressing ?? null,
    attacking: body.attacking ?? null,
    defending: body.defending ?? null,
    description: body.description ?? row.description ?? null,
  }).onConflictDoNothing();

  await db.execute(sql`
    UPDATE manager_suggestions
    SET status = 'approved', reviewed_at = NOW(), updated_at = NOW()
    WHERE id = ${id}
  `);

  res.json({ ok: true });
});

// PATCH /api/admin/manager-suggestions/:id/reject
router.patch("/admin/manager-suggestions/:id/reject", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] ?? "", 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { reason } = (req.body ?? {}) as { reason?: string };
  await db.execute(sql`
    UPDATE manager_suggestions
    SET status = 'rejected', rejection_reason = ${reason ?? null},
        reviewed_at = NOW(), updated_at = NOW()
    WHERE id = ${id}
  `);
  res.json({ ok: true });
});

// ── pesdb.net scraper endpoints ───────────────────────────────────────────────

// GET /api/admin/scrape-pesdb/status
router.get("/admin/scrape-pesdb/status", (_req, res): void => {
  res.json(pesdbStatus);
});

// POST /api/admin/scrape-pesdb/start — start Phase 1 in background
// body: { fromPage?: number, toPage?: number }
router.post("/admin/scrape-pesdb/start", async (req, res): Promise<void> => {
  if (pesdbStatus.running) {
    res.json({ alreadyRunning: true, status: pesdbStatus });
    return;
  }
  const fromPage = Number(req.body?.fromPage ?? 1);
  const toPage = req.body?.toPage ? Number(req.body.toPage) : undefined;

  // Fire and forget — scraper runs in background
  void startPhase1(fromPage, toPage);

  // Give it a moment to update state
  await new Promise(r => setTimeout(r, 150));
  res.json({ ok: true, status: pesdbStatus });
});

// POST /api/admin/scrape-pesdb/stop
router.post("/admin/scrape-pesdb/stop", (_req, res): void => {
  stopScrape();
  res.json({ ok: true });
});

// POST /api/admin/scrape-pesdb/phase2 — run one batch of detailed stat scraping
// body: { limit?: number, offset?: number }
router.post("/admin/scrape-pesdb/phase2", async (req, res): Promise<void> => {
  const limit = Math.min(200, Number(req.body?.limit ?? 100));
  const offset = Number(req.body?.offset ?? pesdbStatus.phase2Offset);
  try {
    const result = await runPhase2Batch(limit, offset);
    res.json(result);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(500).json({ error: msg });
  }
});

// ── POST /api/admin/restore-players ──────────────────────────────────────────
// Restaura todos os jogadores e cartas do seed JSON embutido no servidor.
// Útil para sincronizar o banco de produção depois de um novo deploy.
// Seguro: upsert via ON CONFLICT — não duplica dados já existentes.
router.post("/admin/restore-players", async (_req, res): Promise<void> => {
  try {
    const fs   = await import("node:fs/promises");
    const path = await import("node:path");
    const { fileURLToPath } = await import("node:url");

    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const seedDir   = path.join(__dirname, "../seeds");

    // ── 1. players ──────────────────────────────────────────────────────────
    const playerRows = JSON.parse(
      await fs.readFile(path.join(seedDir, "players.json"), "utf8")
    ) as Array<{
      id: number; name: string; club: string; position: string;
      nationality: string | null; age: number | null; jersey_number: number | null;
      external_id: string | null; api_team_id: number | null;
    }>;

    let playersInserted = 0;
    const CHUNK = 200;
    for (let i = 0; i < playerRows.length; i += CHUNK) {
      const chunk = playerRows.slice(i, i + CHUNK);
      const values = chunk.map(r => ({
        id:           r.id,
        name:         r.name,
        club:         r.club,
        position:     r.position,
        nationality:  r.nationality ?? null,
        age:          r.age ?? null,
        jerseyNumber: r.jersey_number ?? null,
        // Omitindo externalId e apiTeamId para evitar conflito de unique constraint
        // em produção onde os mesmos external_ids podem estar associados a IDs diferentes.
      }));
      await db.insert(playersTable).values(values)
        .onConflictDoUpdate({
          target: playersTable.id,
          set: {
            name:        sql`excluded.name`,
            club:        sql`excluded.club`,
            position:    sql`excluded.position`,
            nationality: sql`excluded.nationality`,
            age:         sql`excluded.age`,
          },
        });
      playersInserted += chunk.length;
    }

    // ── 2. player_cards ─────────────────────────────────────────────────────
    const cardRows = JSON.parse(
      await fs.readFile(path.join(seedDir, "player_cards.json"), "utf8")
    ) as Array<{
      id: number; player_id: number; variant: string; overall: number | null;
      pace: number | null; shooting: number | null; passing: number | null;
      dribbling: number | null; defending: number | null; physical: number | null;
      growth_type: string | null; max_pace: number | null; max_shooting: number | null;
      max_passing: number | null; max_dribbling: number | null; max_defending: number | null;
      max_physical: number | null; skills: string[] | null; source: string | null;
      playing_style: string | null;
    }>;

    let cardsInserted = 0;
    for (let i = 0; i < cardRows.length; i += CHUNK) {
      const chunk = cardRows.slice(i, i + CHUNK);
      const values = chunk.map(r => ({
        id:           r.id,
        playerId:     r.player_id,
        variant:      r.variant || "Base",
        overall:      r.overall ?? null,
        pace:         r.pace ?? null,
        shooting:     r.shooting ?? null,
        passing:      r.passing ?? null,
        dribbling:    r.dribbling ?? null,
        defending:    r.defending ?? null,
        physical:     r.physical ?? null,
        growthType:   r.growth_type ?? null,
        maxPace:      r.max_pace ?? null,
        maxShooting:  r.max_shooting ?? null,
        maxPassing:   r.max_passing ?? null,
        maxDribbling: r.max_dribbling ?? null,
        maxDefending: r.max_defending ?? null,
        maxPhysical:  r.max_physical ?? null,
        skills:       r.skills ?? null,
        source:       r.source ?? "generated",
        playingStyle: r.playing_style ?? null,
      }));
      await db.insert(playerCardsTable).values(values)
        .onConflictDoUpdate({
          target: [playerCardsTable.playerId, playerCardsTable.variant],
          set: {
            overall:      sql`excluded.overall`,
            pace:         sql`excluded.pace`,
            shooting:     sql`excluded.shooting`,
            passing:      sql`excluded.passing`,
            dribbling:    sql`excluded.dribbling`,
            defending:    sql`excluded.defending`,
            physical:     sql`excluded.physical`,
            playingStyle: sql`excluded.playing_style`,
          },
        });
      cardsInserted += chunk.length;
    }

    res.json({ ok: true, playersInserted, cardsInserted });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    res.status(500).json({ error: msg });
  }
});

// ── GET /api/admin/users ──────────────────────────────────────────────────────
router.get("/admin/users", async (_req, res): Promise<void> => {
  const users = await db
    .select({ id: usersTable.id, username: usersTable.username, role: usersTable.role })
    .from(usersTable)
    .orderBy(usersTable.username);
  res.json({ users });
});

// ── POST /api/admin/users — cria um novo usuário ──────────────────────────────
router.post("/admin/users", async (req, res): Promise<void> => {
  const { username, password } = (req.body ?? {}) as { username?: string; password?: string };
  if (!username?.trim() || !password) {
    res.status(400).json({ error: "username e password são obrigatórios" });
    return;
  }
  if (username.trim().length < 3) {
    res.status(400).json({ error: "username deve ter pelo menos 3 caracteres" });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: "senha deve ter pelo menos 6 caracteres" });
    return;
  }
  const [existing] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.username, username.trim()));
  if (existing) {
    res.status(409).json({ error: "Username já está em uso" });
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const [user] = await db
    .insert(usersTable)
    .values({ username: username.trim(), passwordHash })
    .returning({ id: usersTable.id, username: usersTable.username });
  res.status(201).json({ user });
});

// ── PATCH /api/admin/users/:id/role — promove/rebaixa administrador ──────────
router.patch("/admin/users/:id/role", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id ?? "", 10);
  const { role } = (req.body ?? {}) as { role?: string };
  if (!id) { res.status(400).json({ error: "ID inválido" }); return; }
  if (role !== "admin" && role !== "user") {
    res.status(400).json({ error: 'role deve ser "admin" ou "user"' });
    return;
  }
  // Admin logado por conta não pode rebaixar a si mesmo (evita se trancar fora)
  const requesterId = (req as typeof req & { adminUserId?: number }).adminUserId;
  if (role === "user" && requesterId === id) {
    res.status(400).json({ error: "Você não pode remover sua própria permissão de administrador" });
    return;
  }
  const [user] = await db
    .update(usersTable)
    .set({ role })
    .where(eq(usersTable.id, id))
    .returning({ id: usersTable.id, username: usersTable.username, role: usersTable.role });
  if (!user) { res.status(404).json({ error: "Usuário não encontrado" }); return; }
  res.json({ user });
});

// ── DELETE /api/admin/users/:id — remove usuário ─────────────────────────────
router.delete("/admin/users/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id ?? "", 10);
  if (!id) { res.status(400).json({ error: "ID inválido" }); return; }
  await db.delete(usersTable).where(eq(usersTable.id, id));
  res.json({ ok: true });
});

// ── POST /api/admin/users/:id/reset-password — redefine senha ────────────────
router.post("/admin/users/:id/reset-password", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id ?? "", 10);
  const { password } = (req.body ?? {}) as { password?: string };
  if (!id) { res.status(400).json({ error: "ID inválido" }); return; }
  if (!password || password.length < 6) {
    res.status(400).json({ error: "Nova senha deve ter pelo menos 6 caracteres" });
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  await db.update(usersTable).set({ passwordHash }).where(eq(usersTable.id, id));
  res.json({ ok: true });
});

export default router;

import { Router } from "express";
import { eq, desc, like, or } from "drizzle-orm";
import { db, cardSuggestionsTable, playersTable } from "@workspace/db";
import { requireAuth, type AuthRequest } from "./auth";
import type { Request, Response } from "express";

const router = Router();

const VALID_SUGGESTION_VARIANTS = [
  "Base", "Destaque", "Big Time", "Show Time", "Épico", "Lenda", "Contrato Selecionado",
] as const;

const num = (v: unknown) => (v != null && v !== "" ? Number(v) : null);

/** Fuzzy player lookup by name string.
 *  Tries: exact id → full name LIKE → last word LIKE → any word LIKE */
async function resolvePlayer(
  playerId: unknown,
  playerName: unknown,
): Promise<{ id: number; name: string } | null> {
  // 1. Numeric ID provided
  if (playerId != null && playerId !== "") {
    const [p] = await db
      .select({ id: playersTable.id, name: playersTable.name })
      .from(playersTable)
      .where(eq(playersTable.id, Number(playerId)));
    return p ?? null;
  }

  // 2. Name-based fuzzy search
  const name = typeof playerName === "string" ? playerName.trim() : "";
  if (!name) return null;

  // Try full name first
  const [full] = await db
    .select({ id: playersTable.id, name: playersTable.name })
    .from(playersTable)
    .where(like(playersTable.name, `%${name}%`))
    .limit(1);
  if (full) return full;

  // Try last word (usually last name / surname)
  const words = name.split(/\s+/);
  const lastName = words[words.length - 1];
  if (lastName && lastName.length >= 3) {
    const [byLast] = await db
      .select({ id: playersTable.id, name: playersTable.name })
      .from(playersTable)
      .where(like(playersTable.name, `%${lastName}%`))
      .limit(1);
    if (byLast) return byLast;
  }

  // Try each remaining word (skip very short ones)
  for (const word of words.slice(0, -1)) {
    if (word.length < 4) continue;
    const [byWord] = await db
      .select({ id: playersTable.id, name: playersTable.name })
      .from(playersTable)
      .where(like(playersTable.name, `%${word}%`))
      .limit(1);
    if (byWord) return byWord;
  }

  return null;
}

// ── POST /api/suggestions — submit a card suggestion ─────────────────────
router.post("/suggestions", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const { userId, username } = (req as AuthRequest).user;

  const {
    playerId, playerName, variant, overall, pace, shooting, passing, dribbling, defending, physical,
    growthType, maxPace, maxShooting, maxPassing, maxDribbling, maxDefending, maxPhysical,
    skills, screenshotUrl, detailedStats,
  } = (req.body ?? {}) as Record<string, unknown>;

  if (!variant) {
    res.status(400).json({ error: "variant é obrigatório" });
    return;
  }
  if (!playerId && !playerName) {
    res.status(400).json({ error: "Informe playerId ou playerName" });
    return;
  }
  if (!(VALID_SUGGESTION_VARIANTS as readonly string[]).includes(variant as string)) {
    res.status(400).json({ error: `variant deve ser uma de: ${VALID_SUGGESTION_VARIANTS.join(", ")}` });
    return;
  }

  const player = await resolvePlayer(playerId, playerName);
  if (!player) {
    res.status(404).json({
      error: `Jogador "${playerName ?? playerId}" não encontrado no banco. Busque manualmente pelo nome.`,
    });
    return;
  }

  const [suggestion] = await db
    .insert(cardSuggestionsTable)
    .values({
      playerId: player.id,
      submittedByUserId: userId,
      submittedByUsername: username,
      variant: variant as string,
      overall: num(overall),
      pace: num(pace),
      shooting: num(shooting),
      passing: num(passing),
      dribbling: num(dribbling),
      defending: num(defending),
      physical: num(physical),
      growthType: (growthType as string | null) ?? null,
      maxPace: num(maxPace),
      maxShooting: num(maxShooting),
      maxPassing: num(maxPassing),
      maxDribbling: num(maxDribbling),
      maxDefending: num(maxDefending),
      maxPhysical: num(maxPhysical),
      skills: Array.isArray(skills) ? (skills as string[]) : [],
      screenshotUrl: (screenshotUrl as string | null) ?? null,
      detailedStats: (detailedStats != null && typeof detailedStats === "object") ? detailedStats : null,
      status: "pending",
    })
    .returning();

  res.status(201).json(suggestion);
});

// ── GET /api/suggestions/my — user's own submissions ─────────────────────
router.get("/suggestions/my", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const { userId } = (req as AuthRequest).user;

  const rows = await db
    .select({
      id: cardSuggestionsTable.id,
      variant: cardSuggestionsTable.variant,
      overall: cardSuggestionsTable.overall,
      status: cardSuggestionsTable.status,
      rejectionReason: cardSuggestionsTable.rejectionReason,
      createdAt: cardSuggestionsTable.createdAt,
      playerName: playersTable.name,
      playerClub: playersTable.club,
    })
    .from(cardSuggestionsTable)
    .innerJoin(playersTable, eq(cardSuggestionsTable.playerId, playersTable.id))
    .where(eq(cardSuggestionsTable.submittedByUserId, userId))
    .orderBy(desc(cardSuggestionsTable.createdAt));

  res.json({ suggestions: rows });
});

export default router;

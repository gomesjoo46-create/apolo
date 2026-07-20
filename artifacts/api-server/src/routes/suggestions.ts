import { Router } from "express";
import { eq, desc } from "drizzle-orm";
import { db, cardSuggestionsTable, playersTable } from "@workspace/db";
import { requireAuth, type AuthRequest } from "./auth";
import type { Request, Response } from "express";

const router = Router();

const VALID_SUGGESTION_VARIANTS = [
  "Base", "Destaque", "Big Time", "Show Time", "Épico", "Lenda", "Contrato Selecionado",
] as const;

const num = (v: unknown) => (v != null && v !== "" ? Number(v) : null);

// ── POST /api/suggestions — submit a card suggestion ─────────────────────
router.post("/suggestions", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const { userId, username } = (req as AuthRequest).user;

  const {
    playerId, variant, overall, pace, shooting, passing, dribbling, defending, physical,
    growthType, maxPace, maxShooting, maxPassing, maxDribbling, maxDefending, maxPhysical,
    skills, screenshotUrl, detailedStats,
  } = (req.body ?? {}) as Record<string, unknown>;

  if (!playerId || !variant) {
    res.status(400).json({ error: "playerId e variant são obrigatórios" });
    return;
  }
  if (!(VALID_SUGGESTION_VARIANTS as readonly string[]).includes(variant as string)) {
    res.status(400).json({ error: `variant deve ser uma de: ${VALID_SUGGESTION_VARIANTS.join(", ")}` });
    return;
  }

  const [player] = await db
    .select({ id: playersTable.id, name: playersTable.name })
    .from(playersTable)
    .where(eq(playersTable.id, Number(playerId)));
  if (!player) {
    res.status(404).json({ error: "Jogador não encontrado" });
    return;
  }

  const [suggestion] = await db
    .insert(cardSuggestionsTable)
    .values({
      playerId: Number(playerId),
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

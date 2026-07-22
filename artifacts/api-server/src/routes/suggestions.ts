import { Router } from "express";
import { eq, desc, ilike } from "drizzle-orm";
import { db, cardSuggestionsTable, playersTable } from "@workspace/db";
import { requireAuth, type AuthRequest } from "./auth";
import type { Request, Response } from "express";

const router = Router();

const VALID_SUGGESTION_VARIANTS = [
  "Base", "Destaque", "Big Time", "Show Time", "Épico", "Lenda", "Contrato Selecionado",
] as const;

const num = (v: unknown) => (v != null && v !== "" ? Number(v) : null);

/**
 * Resolve player from playerId OR exact playerName match.
 * If playerId is provided → exact ID lookup.
 * If playerName is provided → case-insensitive EXACT full-name match only (no partial/fuzzy).
 * If no match found → creates a new player record with the exact AI-detected name.
 * Never does partial/substring matching to avoid associating wrong players.
 */
async function resolveOrCreatePlayer(
  playerId: unknown,
  playerName: unknown,
  playerPosition: unknown,
): Promise<{ id: number; name: string; isNew: boolean }> {
  // 1. Numeric ID provided → exact ID lookup
  if (playerId != null && playerId !== "") {
    const [p] = await db
      .select({ id: playersTable.id, name: playersTable.name })
      .from(playersTable)
      .where(eq(playersTable.id, Number(playerId)));
    if (!p) throw new Error(`Jogador com ID ${playerId} não encontrado`);
    return { ...p, isNew: false };
  }

  // 2. Name-based lookup — EXACT case-insensitive full name only
  const name = typeof playerName === "string" ? playerName.trim() : "";
  if (!name) throw new Error("Informe playerId ou playerName");

  const [exact] = await db
    .select({ id: playersTable.id, name: playersTable.name })
    .from(playersTable)
    .where(ilike(playersTable.name, name))
    .limit(1);

  if (exact) return { ...exact, isNew: false };

  // 3. No exact match → create a new player record with the exact AI name
  const position =
    typeof playerPosition === "string" && playerPosition.trim()
      ? playerPosition.trim()
      : "CF";

  const [created] = await db
    .insert(playersTable)
    .values({
      name,
      club: "Não informado",
      position,
      externalId: `ai_suggestion_${Date.now()}`,
    })
    .returning({ id: playersTable.id, name: playersTable.name });

  return { ...created!, isNew: true };
}

// ── POST /api/suggestions — submit a card suggestion ─────────────────────
router.post("/suggestions", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const { userId, username } = (req as AuthRequest).user;

  const {
    playerId, playerName, playerPosition,
    variant, overall, pace, shooting, passing, dribbling, defending, physical,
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

  let player: { id: number; name: string; isNew: boolean };
  try {
    player = await resolveOrCreatePlayer(playerId, playerName, playerPosition);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Erro ao resolver jogador" });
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

  res.status(201).json({ ...suggestion, playerIsNew: player.isNew, resolvedPlayerName: player.name });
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

/**
 * Manager Suggestions API
 * Users submit manager suggestions → admin approves via /admin/manager-suggestions
 */
import { Router } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "./auth";

const router = Router();

// POST /api/manager-suggestions — authenticated users submit a new suggestion
router.post("/manager-suggestions", requireAuth, async (req, res): Promise<void> => {
  const user = (req as unknown as { user?: { userId: number; username: string } }).user;
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const { name, nationality, playStyle, supportedFormations, description, screenshotUrl } = (req.body ?? {}) as {
    name?: string;
    nationality?: string;
    playStyle?: string;
    supportedFormations?: string[];
    description?: string;
    screenshotUrl?: string;
  };

  if (!name || typeof name !== "string" || name.trim().length < 2) {
    res.status(400).json({ error: "Nome do técnico é obrigatório" });
    return;
  }

  // Build a PostgreSQL array literal string, e.g. '{"4-3-3","4-2-3-1"}'
  const formations = (supportedFormations ?? []);
  const pgArrayLiteral = "{" + formations.map(f => `"${f.replace(/"/g, '\\"')}"`).join(",") + "}";

  const result = await db.execute(sql`
    INSERT INTO manager_suggestions
      (name, nationality, play_style, supported_formations, description, screenshot_url,
       submitted_by_user_id, submitted_by_username, status, created_at, updated_at)
    VALUES
      (${name.trim()}, ${nationality ?? null}, ${playStyle ?? null},
       ${pgArrayLiteral}::text[], ${description ?? null},
       ${screenshotUrl ?? null}, ${user.userId}, ${user.username},
       'pending', NOW(), NOW())
    RETURNING id, name, status
  `);

  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? [];
  res.status(201).json(rows[0] ?? { ok: true });
});

// GET /api/manager-suggestions/my — user sees their own submissions
router.get("/manager-suggestions/my", requireAuth, async (req, res): Promise<void> => {
  const user = (req as unknown as { user?: { userId: number } }).user;
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const result = await db.execute(sql`
    SELECT id, name, play_style, status, rejection_reason, created_at
    FROM manager_suggestions
    WHERE submitted_by_user_id = ${user.userId}
    ORDER BY created_at DESC
  `);

  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? [];
  res.json(rows);
});

export default router;

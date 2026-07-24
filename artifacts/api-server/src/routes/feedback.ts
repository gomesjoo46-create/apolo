import { Router } from "express";
import { db, userFeedbackTable } from "@workspace/db";
import { desc } from "drizzle-orm";

const router = Router();

// POST /api/feedback — envia feedback de usuário (sem auth)
router.post("/feedback", async (req, res): Promise<void> => {
  const { sessionId, text } = req.body as { sessionId?: string; text?: string };
  if (!text || typeof text !== "string" || text.trim().length < 5) {
    res.status(400).json({ error: "Mensagem muito curta" });
    return;
  }
  await db.insert(userFeedbackTable).values({
    sessionId: typeof sessionId === "string" ? sessionId.slice(0, 64) : null,
    textContent: text.trim().slice(0, 2000),
  });
  res.status(201).json({ ok: true });
});

// GET /api/admin/feedback — lista feedback (admin only)
router.get("/admin/feedback", async (req, res): Promise<void> => {
  const adminKey = req.headers["x-admin-key"];
  if (!adminKey || adminKey !== process.env.ADMIN_KEY) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const rows = await db
    .select()
    .from(userFeedbackTable)
    .orderBy(desc(userFeedbackTable.createdAt))
    .limit(200);
  res.json({ feedback: rows });
});

export default router;

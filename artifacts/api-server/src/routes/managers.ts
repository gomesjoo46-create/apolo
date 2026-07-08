import { Router } from "express";
import { eq, like, and, type SQL } from "drizzle-orm";
import { db, managersTable } from "@workspace/db";
import { GetManagersQueryParams, GetManagerParams } from "@workspace/api-zod";

const router = Router();

router.get("/managers", async (req, res): Promise<void> => {
  const parsed = GetManagersQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { playStyle, search } = parsed.data;
  const conditions: SQL[] = [];
  if (playStyle) conditions.push(eq(managersTable.playStyle, playStyle));
  if (search) conditions.push(like(managersTable.name, `%${search}%`));

  const managers = await db
    .select()
    .from(managersTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined);

  res.json(managers);
});

router.get("/managers/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const paramParsed = GetManagerParams.safeParse({ id: parseInt(raw, 10) });
  if (!paramParsed.success) { res.status(400).json({ error: "Invalid id" }); return; }

  const [manager] = await db
    .select()
    .from(managersTable)
    .where(eq(managersTable.id, paramParsed.data.id));

  if (!manager) { res.status(404).json({ error: "Not found" }); return; }
  res.json(manager);
});

export default router;

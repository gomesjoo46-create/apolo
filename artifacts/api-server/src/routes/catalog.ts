import { Router } from "express";
import { like, or, type SQL } from "drizzle-orm";
import { db, playersTable, managersTable } from "@workspace/db";
import { GetCatalogQueryParams } from "@workspace/api-zod";

const router = Router();

router.get("/catalog", async (req, res): Promise<void> => {
  const parsed = GetCatalogQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { search } = parsed.data;

  const playerConditions: SQL[] = [];
  if (search) playerConditions.push(like(playersTable.name, `%${search}%`));

  const managerConditions: SQL[] = [];
  if (search) managerConditions.push(like(managersTable.name, `%${search}%`));

  const [players, managers] = await Promise.all([
    db.select().from(playersTable).where(playerConditions.length > 0 ? or(...playerConditions) : undefined),
    db.select().from(managersTable).where(managerConditions.length > 0 ? or(...managerConditions) : undefined),
  ]);

  res.json({
    players,
    managers,
    total: players.length + managers.length,
  });
});

export default router;

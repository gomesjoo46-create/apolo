import { Router } from "express";
import { like, eq, and, type SQL } from "drizzle-orm";
import { db, playersTable, managersTable, playerCardsTable } from "@workspace/db";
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
    db
      .select({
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
      })
      .from(playersTable)
      .leftJoin(
        playerCardsTable,
        and(
          eq(playerCardsTable.playerId, playersTable.id),
          eq(playerCardsTable.variant, "Base"),
        ),
      )
      .where(playerConditions.length > 0 ? and(...playerConditions) : undefined),
    db
      .select()
      .from(managersTable)
      .where(managerConditions.length > 0 ? and(...managerConditions) : undefined),
  ]);

  res.json({ players, managers, total: players.length + managers.length });
});

export default router;

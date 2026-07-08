import { Router } from "express";
import { db, formationsTable } from "@workspace/db";

const router = Router();

router.get("/formations", async (req, res): Promise<void> => {
  const formations = await db.select().from(formationsTable);
  res.json(formations);
});

export default router;

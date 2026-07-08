import { pgTable, text, serial, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const formationsTable = pgTable("formations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  positions: text("positions").array().notNull().default([]),
  style: text("style").notNull(),
  description: text("description").notNull(),
  attackRating: integer("attack_rating"),
  defenseRating: integer("defense_rating"),
  midRating: integer("mid_rating"),
});

export const insertFormationSchema = createInsertSchema(formationsTable).omit({ id: true });
export type InsertFormation = z.infer<typeof insertFormationSchema>;
export type Formation = typeof formationsTable.$inferSelect;

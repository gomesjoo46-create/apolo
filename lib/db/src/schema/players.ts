import { pgTable, text, serial, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const playersTable = pgTable("players", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  club: text("club").notNull(),
  position: text("position").notNull(),
  overall: integer("overall").notNull(),
  nationality: text("nationality"),
  age: integer("age"),
  pace: integer("pace"),
  shooting: integer("shooting"),
  passing: integer("passing"),
  dribbling: integer("dribbling"),
  defending: integer("defending"),
  physical: integer("physical"),
});

export const insertPlayerSchema = createInsertSchema(playersTable).omit({ id: true });
export type InsertPlayer = z.infer<typeof insertPlayerSchema>;
export type Player = typeof playersTable.$inferSelect;

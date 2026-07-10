import { pgTable, text, serial, integer, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { playersTable } from "./players";

export const CARD_VARIANTS = ["Base", "Destaque", "Big Time", "Épico", "Lenda"] as const;
export type CardVariant = (typeof CARD_VARIANTS)[number];

export const playerCardsTable = pgTable("player_cards", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id")
    .notNull()
    .references(() => playersTable.id, { onDelete: "cascade" }),
  variant: text("variant").notNull().default("Base"),
  overall: integer("overall"),
  pace: integer("pace"),
  shooting: integer("shooting"),
  passing: integer("passing"),
  dribbling: integer("dribbling"),
  defending: integer("defending"),
  physical: integer("physical"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
}, (t) => [
  unique("player_cards_player_variant").on(t.playerId, t.variant),
]);

export const insertPlayerCardSchema = createInsertSchema(playerCardsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertPlayerCard = z.infer<typeof insertPlayerCardSchema>;
export type PlayerCard = typeof playerCardsTable.$inferSelect;

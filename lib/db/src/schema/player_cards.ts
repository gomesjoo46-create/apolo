import { pgTable, text, serial, integer, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { playersTable } from "./players";

export const CARD_VARIANTS = [
  "Base", "Destaque", "Big Time", "Show Time", "Épico", "Lenda", "Contrato Selecionado",
] as const;
export type CardVariant = (typeof CARD_VARIANTS)[number];

export const SUGGESTION_VARIANTS = CARD_VARIANTS.filter(v => v !== "Base") as readonly string[];

export const GROWTH_TYPES = ["Explosivo", "Equilibrado", "Fixo"] as const;
export type GrowthType = (typeof GROWTH_TYPES)[number];

export const CARD_SOURCES = ["generated", "admin", "community", "pesdb"] as const;
export type CardSource = (typeof CARD_SOURCES)[number];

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
  // Growth system (filled by community suggestions or admin)
  growthType: text("growth_type"),
  maxPace: integer("max_pace"),
  maxShooting: integer("max_shooting"),
  maxPassing: integer("max_passing"),
  maxDribbling: integer("max_dribbling"),
  maxDefending: integer("max_defending"),
  maxPhysical: integer("max_physical"),
  playingStyle: text("playing_style"),          // estilo de jogo real (ex: "Destruidor", "Lateral Ofensivo")
  skills: text("skills").array(),
  source: text("source").default("generated"), // generated | admin | community
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
}, (t) => [
  unique("player_cards_player_variant").on(t.playerId, t.variant),
]);

export const insertPlayerCardSchema = createInsertSchema(playerCardsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertPlayerCard = z.infer<typeof insertPlayerCardSchema>;
export type PlayerCard = typeof playerCardsTable.$inferSelect;

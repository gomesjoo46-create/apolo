import { pgTable, text, serial, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const playersTable = pgTable("players", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  club: text("club").notNull(),
  position: text("position").notNull(),
  nationality: text("nationality"),
  jerseyNumber: integer("jersey_number"),
  age: integer("age"),
  externalId: text("external_id").unique(), // API-Football player ID
  apiTeamId: integer("api_team_id"),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  // Screenshot de referência do jogador no eFootball (base64 JPEG/PNG comprimido)
  // Usado para reconhecimento visual confiável na análise de prints do time
  referenceImage: text("reference_image"),
});

export const insertPlayerSchema = createInsertSchema(playersTable).omit({ id: true });
export type InsertPlayer = z.infer<typeof insertPlayerSchema>;
export type Player = typeof playersTable.$inferSelect;

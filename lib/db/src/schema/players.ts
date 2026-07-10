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
});

export const insertPlayerSchema = createInsertSchema(playersTable).omit({ id: true });
export type InsertPlayer = z.infer<typeof insertPlayerSchema>;
export type Player = typeof playersTable.$inferSelect;

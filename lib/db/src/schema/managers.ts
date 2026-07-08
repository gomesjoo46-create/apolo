import { pgTable, text, serial, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const managersTable = pgTable("managers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  nationality: text("nationality").notNull(),
  playStyle: text("play_style").notNull(),
  supportedFormations: text("supported_formations").array().notNull().default([]),
  possession: integer("possession"),
  pressing: integer("pressing"),
  attacking: integer("attacking"),
  defending: integer("defending"),
  description: text("description"),
});

export const insertManagerSchema = createInsertSchema(managersTable).omit({ id: true });
export type InsertManager = z.infer<typeof insertManagerSchema>;
export type Manager = typeof managersTable.$inferSelect;

import { pgTable, text, serial, integer, timestamp, jsonb } from "drizzle-orm/pg-core";
import { playersTable } from "./players";
import { usersTable } from "./users";

export const SUGGESTION_STATUSES = ["pending", "approved", "rejected"] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

export const cardSuggestionsTable = pgTable("card_suggestions", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id")
    .notNull()
    .references(() => playersTable.id, { onDelete: "cascade" }),
  submittedByUserId: integer("submitted_by_user_id")
    .notNull()
    .references(() => usersTable.id),
  submittedByUsername: text("submitted_by_username").notNull(),
  variant: text("variant").notNull(),
  overall: integer("overall"),
  pace: integer("pace"),
  shooting: integer("shooting"),
  passing: integer("passing"),
  dribbling: integer("dribbling"),
  defending: integer("defending"),
  physical: integer("physical"),
  growthType: text("growth_type"),
  maxPace: integer("max_pace"),
  maxShooting: integer("max_shooting"),
  maxPassing: integer("max_passing"),
  maxDribbling: integer("max_dribbling"),
  maxDefending: integer("max_defending"),
  maxPhysical: integer("max_physical"),
  skills: text("skills").array(),
  screenshotUrl: text("screenshot_url"),
  detailedStats: jsonb("detailed_stats"),
  status: text("status").notNull().default("pending"),
  rejectionReason: text("rejection_reason"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

export type CardSuggestion = typeof cardSuggestionsTable.$inferSelect;

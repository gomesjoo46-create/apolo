import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const userFeedbackTable = pgTable("user_feedback", {
  id: serial("id").primaryKey(),
  sessionId: text("session_id"),
  textContent: text("text_content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

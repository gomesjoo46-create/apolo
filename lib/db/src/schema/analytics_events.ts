import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const analyticsEventsTable = pgTable("analytics_events", {
  id: serial("id").primaryKey(),
  sessionId: text("session_id").notNull(),
  eventType: text("event_type").notNull(), // 'page_view'
  route: text("route"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

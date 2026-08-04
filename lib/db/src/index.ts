import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

// SSL: bancos externos (Neon, Supabase, Render Postgres) exigem TLS.
// Ativa automaticamente, exceto para hosts locais/internos (dev no Replit).
// Pode ser forçado com DATABASE_SSL=true|false.
function resolveSsl(): false | { rejectUnauthorized: boolean } {
  const forced = process.env.DATABASE_SSL?.toLowerCase();
  if (forced === "false") return false;
  if (forced === "true") return { rejectUnauthorized: false };
  try {
    const host = new URL(process.env.DATABASE_URL!).hostname;
    const isLocal =
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "helium" ||
      host.endsWith(".internal");
    return isLocal ? false : { rejectUnauthorized: false };
  } catch {
    return false;
  }
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: resolveSsl(),
});
export const db = drizzle(pool, { schema });

export * from "./schema";

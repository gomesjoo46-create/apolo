import { Router } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

const router = Router();

// POST /api/analytics/event — registra page view (sem auth)
router.post("/analytics/event", async (req, res): Promise<void> => {
  const { sessionId, eventType = "page_view", route } = req.body as {
    sessionId?: string; eventType?: string; route?: string;
  };
  if (!sessionId || typeof sessionId !== "string" || sessionId.length > 64) {
    res.status(400).json({ error: "sessionId inválido" });
    return;
  }
  // Pega IP real do visitante (considera proxy Replit)
  const rawIp = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim()
             ?? req.socket.remoteAddress
             ?? null;

  try {
    await db.execute(sql`
      INSERT INTO analytics_events (session_id, event_type, route, ip_address)
      VALUES (${sessionId}, ${eventType}, ${route ?? null}, ${rawIp})
    `);
    res.status(204).send();
  } catch {
    res.status(204).send(); // fire-and-forget: nunca retorna erro pro cliente
  }
});

// GET /api/admin/analytics — estatísticas de acesso (admin only)
router.get("/admin/analytics", async (req, res): Promise<void> => {
  const adminKey = req.headers["x-admin-key"];
  if (!adminKey || adminKey !== process.env.ADMIN_KEY) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const [todayResult, weekResult, totalResult, pagesResult, dailyResult, ipResult] = await Promise.all([
    db.execute(sql`
      SELECT COUNT(DISTINCT session_id)::int AS count
      FROM analytics_events
      WHERE created_at >= NOW() - INTERVAL '1 day'
    `),
    db.execute(sql`
      SELECT COUNT(DISTINCT session_id)::int AS count
      FROM analytics_events
      WHERE created_at >= NOW() - INTERVAL '7 days'
    `),
    db.execute(sql`
      SELECT COUNT(DISTINCT session_id)::int AS count
      FROM analytics_events
    `),
    db.execute(sql`
      SELECT route, COUNT(*)::int AS views
      FROM analytics_events
      WHERE route IS NOT NULL
      GROUP BY route
      ORDER BY views DESC
      LIMIT 10
    `),
    db.execute(sql`
      SELECT DATE(created_at AT TIME ZONE 'America/Sao_Paulo') AS day,
             COUNT(DISTINCT session_id)::int AS sessions,
             COUNT(DISTINCT ip_address)::int AS unique_ips
      FROM analytics_events
      WHERE created_at >= NOW() - INTERVAL '7 days'
      GROUP BY day
      ORDER BY day
    `),
    // Contagem por IP único (mais confiável que session_id para contar aparelhos)
    db.execute(sql`
      SELECT
        COUNT(DISTINCT ip_address)::int AS total_ips,
        COUNT(DISTINCT CASE WHEN created_at >= NOW() - INTERVAL '1 day'  THEN ip_address END)::int AS today_ips,
        COUNT(DISTINCT CASE WHEN created_at >= NOW() - INTERVAL '7 days' THEN ip_address END)::int AS week_ips
      FROM analytics_events
      WHERE ip_address IS NOT NULL
    `),
  ]);

  const ipRow = ipResult.rows[0] as { total_ips: number; today_ips: number; week_ips: number } | undefined;

  res.json({
    today:     (todayResult.rows[0] as { count: number })?.count ?? 0,
    week:      (weekResult.rows[0]  as { count: number })?.count ?? 0,
    total:     (totalResult.rows[0] as { count: number })?.count ?? 0,
    todayIps:  ipRow?.today_ips  ?? 0,
    weekIps:   ipRow?.week_ips   ?? 0,
    totalIps:  ipRow?.total_ips  ?? 0,
    byPage:    pagesResult.rows,
    daily:     dailyResult.rows,
  });
});

export default router;

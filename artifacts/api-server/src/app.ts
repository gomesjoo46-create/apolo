import express, { type Express } from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
// 20mb limit covers base64-encoded screenshots from the image analysis endpoints
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));

app.use("/api", router);

// ── Frontend estático (hospedagem externa: Render, Railway etc.) ────────────
// No Replit, o frontend é servido separadamente pela plataforma. Em um serviço
// externo de processo único, o api-server também serve o build do Vite se ele
// existir (SERVE_STATIC=true ou detecção automática em produção).
const staticDir =
  process.env.STATIC_DIR ??
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../apolo-games/dist/public",
  );

if (
  process.env.SERVE_STATIC !== "false" &&
  process.env.NODE_ENV === "production" &&
  fs.existsSync(path.join(staticDir, "index.html"))
) {
  logger.info({ staticDir }, "Serving frontend static build");
  app.use(express.static(staticDir));
  // SPA fallback: qualquer rota que não seja /api devolve o index.html
  app.get(/^\/(?!api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(path.join(staticDir, "index.html"));
  });
}

export default app;

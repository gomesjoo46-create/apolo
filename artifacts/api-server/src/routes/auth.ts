import { Router, type Request, type Response, type NextFunction } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";

const router = Router();

function jwtSecret(): string {
  return process.env["SESSION_SECRET"] ?? "apolo-games-dev-secret";
}

function signToken(userId: number, username: string): string {
  return jwt.sign({ userId, username }, jwtSecret(), { expiresIn: "30d" });
}

// ── POST /api/auth/register — DESABILITADO (registro público encerrado) ──────
router.post("/auth/register", (_req: Request, res: Response): void => {
  res.status(403).json({ error: "Registro público encerrado. Solicite acesso ao administrador." });
});

// ── POST /api/auth/login ──────────────────────────────────────────────────
router.post("/auth/login", async (req: Request, res: Response): Promise<void> => {
  const { username, password } = (req.body ?? {}) as { username?: string; password?: string };
  if (!username || !password) {
    res.status(400).json({ error: "username e password são obrigatórios" });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.username, username.trim()));
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    res.status(401).json({ error: "Credenciais inválidas" });
    return;
  }

  res.json({
    token: signToken(user.id, user.username),
    user: { id: user.id, username: user.username },
  });
});

// ── GET /api/auth/me ──────────────────────────────────────────────────────
router.get("/auth/me", (req: Request, res: Response): void => {
  const header = req.headers["authorization"];
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Token não fornecido" });
    return;
  }
  try {
    const payload = jwt.verify(header.slice(7), jwtSecret()) as { userId: number; username: string };
    res.json({ user: { id: payload.userId, username: payload.username } });
  } catch {
    res.status(401).json({ error: "Token inválido ou expirado" });
  }
});

// ── Auth middleware (exported for use in other routes) ─────────────────────
export interface AuthRequest extends Request {
  user: { userId: number; username: string };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers["authorization"];
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Autenticação necessária" });
    return;
  }
  try {
    const payload = jwt.verify(header.slice(7), jwtSecret()) as { userId: number; username: string };
    (req as AuthRequest).user = payload;
    next();
  } catch {
    res.status(401).json({ error: "Token inválido ou expirado" });
  }
}

export default router;

import { Router, type Request, type Response, type NextFunction } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";

const router = Router();

function jwtSecret(): string {
  const secret = process.env["SESSION_SECRET"];
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      // Em produção externa (Render/Vercel) o segredo é obrigatório —
      // sem ele os tokens seriam assinados com um valor conhecido.
      throw new Error("SESSION_SECRET must be set in production.");
    }
    return "apolo-games-dev-secret";
  }
  return secret;
}

function signToken(userId: number, username: string, role: string): string {
  return jwt.sign({ userId, username, role }, jwtSecret(), { expiresIn: "30d" });
}

// ── POST /api/auth/register ───────────────────────────────────────────────
router.post("/auth/register", async (req: Request, res: Response): Promise<void> => {
  const { username, password } = (req.body ?? {}) as { username?: string; password?: string };
  if (!username?.trim() || !password) {
    res.status(400).json({ error: "username e password são obrigatórios" });
    return;
  }
  if (username.trim().length < 3) {
    res.status(400).json({ error: "username deve ter pelo menos 3 caracteres" });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: "password deve ter pelo menos 6 caracteres" });
    return;
  }

  const [existing] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.username, username.trim()));
  if (existing) {
    res.status(409).json({ error: "Username já está em uso" });
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const [user] = await db
    .insert(usersTable)
    .values({ username: username.trim(), passwordHash })
    .returning({ id: usersTable.id, username: usersTable.username, role: usersTable.role });

  res.status(201).json({ token: signToken(user!.id, user!.username, user!.role), user });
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
    token: signToken(user.id, user.username, user.role),
    user: { id: user.id, username: user.username, role: user.role },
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
    const payload = jwt.verify(header.slice(7), jwtSecret()) as { userId: number; username: string; role?: string };
    res.json({ user: { id: payload.userId, username: payload.username, role: payload.role ?? "user" } });
  } catch {
    res.status(401).json({ error: "Token inválido ou expirado" });
  }
});

// ── Auth middleware (exported for use in other routes) ─────────────────────
export interface AuthRequest extends Request {
  user: { userId: number; username: string; role?: string };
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

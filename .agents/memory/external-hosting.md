---
name: External hosting portability
description: How the project runs outside Replit (Render/Vercel + Neon/Supabase) — env conventions and dual-mode clients
---

The project supports two runtime environments; keep new code compatible with both:

- **DB SSL** is auto-detected in `lib/db`: local/internal hosts (localhost, helium, *.internal) → no SSL; anything else → SSL. Override with `DATABASE_SSL=true|false`. **Why:** Neon/Supabase require TLS; Replit's internal DB rejects it.
- **Gemini** clients (both `client.ts` and `image/client.ts` in lib/integrations-gemini-ai) accept either the Replit proxy vars (`AI_INTEGRATIONS_GEMINI_*`) or a plain `GEMINI_API_KEY` for the public Google API. Any new Gemini entry point must keep this dual-mode pattern — a module-load throw on missing proxy vars breaks external hosting.
- **api-server serves the frontend build** (`artifacts/apolo-games/dist/public`) when `NODE_ENV=production` and the build exists — single-service deploy on Render. Disable with `SERVE_STATIC=false`. On Replit, the platform serves static separately, so this stays off in dev.
- `SESSION_SECRET` is mandatory when `NODE_ENV=production` (throws otherwise).

**How to apply:** deployment instructions for the user live in `DEPLOY.md` at repo root.

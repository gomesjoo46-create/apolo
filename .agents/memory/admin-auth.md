---
name: Admin auth pattern
description: How /api/admin/* auth works — master key OR admin-role user JWT
---
Admin access has two paths, checked in the /api/admin middleware:
1. `X-Admin-Key` header matching `ADMIN_KEY` env var (owner's master key).
2. `Authorization: Bearer <JWT>` of a user whose `users.role` is `"admin"`.

Rules:
- The JWT path requires a real `SESSION_SECRET` (no dev fallback) and **revalidates role in the DB on every request** — demotion takes effect immediately; never trust the role claim inside the token alone.
- JWT-authenticated admins cannot demote themselves (400) to avoid lockout; the master key can always fix roles.
- Frontend (`Admin.tsx`) stores either the master key or `jwt:<token>` in localStorage under `apolo_admin_key`; `adminFetch` picks the right header based on the `jwt:` prefix.

**Why:** owner wanted to grant staff mobile access to the admin area without sharing the master key.

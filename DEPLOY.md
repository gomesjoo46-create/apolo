# Hospedagem externa — APOLO GAMES

O projeto agora é portável: funciona no Replit (dev) e em serviços externos
(Render, Railway, Vercel) com banco Neon ou Supabase. Nenhum código depende
mais de infraestrutura exclusiva do Replit.

## Arquitetura

- **Backend**: `artifacts/api-server` (Express, rotas em `/api/*`, escuta em `$PORT`)
- **Frontend**: `artifacts/apolo-games` (React + Vite, build em `artifacts/apolo-games/dist/public`)
- Em produção externa, o próprio api-server serve o frontend (detecção automática
  quando `NODE_ENV=production` e o build do Vite existe). Ou seja: **um único
  serviço** resolve tudo — a opção mais simples é o Render.

## Opção recomendada: Render (serviço único)

1. Crie um **Web Service** apontando para o repositório GitHub.
2. Configure:
   - **Build Command**:
     ```
     corepack enable && pnpm install && pnpm --filter @workspace/db run build && pnpm --filter @workspace/integrations-gemini-ai run build && pnpm --filter @workspace/apolo-games run build && pnpm --filter @workspace/api-server run build
     ```
   - **Start Command**:
     ```
     node --enable-source-maps artifacts/api-server/dist/index.mjs
     ```
   - **Runtime**: Node 20+
3. Variáveis de ambiente (seção Environment):

| Variável | Valor | Obrigatória |
|---|---|---|
| `DATABASE_URL` | connection string do Neon/Supabase (veja abaixo) | ✅ |
| `SESSION_SECRET` | string longa e aleatória (ex.: `openssl rand -hex 32`) | ✅ |
| `ADMIN_KEY` | chave master do painel admin (string aleatória) | ✅ |
| `GEMINI_API_KEY` | chave da API do Google Gemini ([aistudio.google.com/apikey](https://aistudio.google.com/apikey)) | ✅ |
| `API_FOOTBALL_KEY` | sua chave da API-Football (sincronização de jogadores) | ✅ |
| `NODE_ENV` | `production` | ✅ |
| `DATABASE_SSL` | só se precisar forçar: `true`/`false` (detecção automática por padrão) | opcional |

O Render define `PORT` automaticamente — não configure.

## Banco de dados (Neon ou Supabase)

1. Crie o banco e copie a connection string:
   - **Neon**: formato `postgresql://user:senha@ep-xxx.region.aws.neon.tech/neondb?sslmode=require`
   - **Supabase**: use a string do **pooler em modo session** (porta 5432, host `*.pooler.supabase.com`)
2. Importe os dados do backup já exportado (`apolo_backup_neon.sql`) pelo SQL
   editor ou `psql`.
3. Se preferir criar o schema do zero (sem dados):
   ```
   DATABASE_URL="<string do Neon/Supabase>" pnpm --filter @workspace/db run push
   ```
4. O SSL é ativado automaticamente para hosts externos — não precisa configurar nada.

## Opção alternativa: Vercel (frontend) + Render (API)

A Vercel não roda servidor Express persistente de forma direta, então o backend
continua no Render (mesmos passos acima, sem o build do frontend). Na Vercel:

- **Root Directory**: `artifacts/apolo-games`
- **Build Command**: `pnpm install && pnpm run build` — **Output**: `dist/public`
- Crie `artifacts/apolo-games/vercel.json` com um rewrite para a API:
  ```json
  { "rewrites": [{ "source": "/api/:path*", "destination": "https://SEU-SERVICO.onrender.com/api/:path*" }] }
  ```

## O que mudou no código para permitir isso

- `lib/db`: SSL automático para bancos externos (Neon/Supabase/Render); hosts
  locais e o banco interno do Replit continuam sem SSL. Força com `DATABASE_SSL`.
- `lib/integrations-gemini-ai`: aceita `GEMINI_API_KEY` (API pública do Google)
  quando as variáveis do proxy do Replit não existem.
- `api-server`: serve o build do frontend em produção (desative com
  `SERVE_STATIC=false`; caminho customizado via `STATIC_DIR`).
- `auth`: `SESSION_SECRET` é obrigatório em produção (sem fallback inseguro).

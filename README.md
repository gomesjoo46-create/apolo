# APOLO GAMES

Aplicativo web para jogadores de eFootball: catálogo de jogadores, formações,
gerentes, comparador de cartas, análise e dicionário do jogo.

## Stack

- TypeScript + React (front-end)
- Express 5 (API)
- PostgreSQL + Drizzle ORM (banco de dados)
- pnpm workspaces

## Rodar

```bash
pnpm install
pnpm --filter @workspace/api-server run dev
```

Requer `DATABASE_URL` (Postgres) nas variáveis de ambiente.

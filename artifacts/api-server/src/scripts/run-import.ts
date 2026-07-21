#!/usr/bin/env tsx
/**
 * run-import.ts — CLI scraper do pesdb.net
 *
 * Uso:
 *   pnpm --filter @workspace/api-server tsx src/scripts/run-import.ts
 *   pnpm --filter @workspace/api-server tsx src/scripts/run-import.ts --from=100 --to=200
 *   pnpm --filter @workspace/api-server tsx src/scripts/run-import.ts --phase=2 --limit=200
 *
 * Flags:
 *   --from=N       Página inicial da Fase 1 (padrão: 1)
 *   --to=N         Página final da Fase 1 (padrão: última, ~795)
 *   --phase=2      Pula Fase 1, roda só Fase 2
 *   --limit=N      Jogadores por lote na Fase 2 (padrão: 500)
 *   --offset=N     Offset inicial para Fase 2 (padrão: 0)
 */

import { db, playersTable, playerCardsTable } from "@workspace/db";
import { eq, and, ilike, like } from "drizzle-orm";

// ── CLI args ─────────────────────────────────────────────────────────────────

const args = Object.fromEntries(
  process.argv.slice(2)
    .filter(a => a.startsWith("--"))
    .map(a => {
      const [k, v] = a.slice(2).split("=");
      return [k!, v ?? "true"];
    })
);

const FROM_PAGE  = parseInt(args.from  ?? "1");
const TO_PAGE    = args.to ? parseInt(args.to) : undefined;
const PHASE_ONLY = args.phase === "2" ? 2 : 1;
const P2_LIMIT   = parseInt(args.limit  ?? "500");
const P2_OFFSET  = parseInt(args.offset ?? "0");

// ── Config ───────────────────────────────────────────────────────────────────

const BASE         = "https://www.pesdb.net/efootball/";
const UA           = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";
const PAGE_DELAY   = 500;
const DETAIL_DELAY = 800;
const RATE_MSG     = "making requests too quickly";

// ── Helpers ──────────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

function log(msg: string) {
  const ts = new Date().toTimeString().slice(0, 8);
  console.log(`[${ts}] ${msg}`);
}

async function sleepCountdown(totalMs: number, reason: string) {
  let rem = totalMs;
  while (rem > 0) {
    process.stdout.write(`\r  ⏳ ${reason} — continuando em ${Math.ceil(rem / 1000)}s...   `);
    await sleep(Math.min(2000, rem));
    rem -= 2000;
  }
  process.stdout.write("\r" + " ".repeat(70) + "\r");
}

async function get(url: string, retries = 5): Promise<string | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": UA,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.5",
        },
        signal: AbortSignal.timeout(30_000),
        redirect: "follow",
      });

      if (res.status === 429 || res.status === 503) {
        const wait = (attempt + 1) * 30_000;
        await sleepCountdown(wait, `Rate limit HTTP ${res.status}`);
        continue;
      }

      if (!res.ok) return null;

      const text = await res.text();
      if (text.toLowerCase().includes(RATE_MSG)) {
        const wait = (attempt + 1) * 45_000;
        await sleepCountdown(wait, "Rate limit do pesdb");
        continue;
      }

      return text;
    } catch {
      if (attempt === retries) return null;
      await sleep(5000 * (attempt + 1));
    }
  }
  return null;
}

// ── HTML parsers ─────────────────────────────────────────────────────────────

interface RawPlayer {
  pesdbId: string; name: string; position: string;
  club: string; nationality: string; age: number | null; overall: number;
}

function parseLastPage(html: string): number {
  const all = [...html.matchAll(/page=(\d+)/g)].map(m => parseInt(m[1]!, 10));
  return all.length ? Math.max(...all) : 1;
}

function parseListingRows(html: string): RawPlayer[] {
  const players: RawPlayer[] = [];
  const rows = [...html.matchAll(/<tr><td class="pos[A-Z]+">.*?<\/tr>/gs)];
  for (const [row] of rows) {
    const idName = row.match(/href="\.\/\?id=(\d+)">([^<]+)<\/a>/);
    if (!idName) continue;
    const pesdbId = idName[1]!;
    const name = idName[2]!.trim();
    const posDiv = row.match(/<div[^>]*>([A-Z]+)<\/div>/);
    const position = posDiv ? posDiv[1]! : "CMF";
    const club = row.match(/club_team[^>]+>([^<]+)<\/a>/)?.[1]?.trim() ?? "";
    const nat  = row.match(/nationality[^>]+>([^<]+)<\/a>/)?.[1]?.trim() ?? "";
    const ageM = row.match(/class="c\d+">(\d+)<\/td>/);
    const age  = ageM ? parseInt(ageM[1]!, 10) : null;
    const ov   = row.match(/class="selected c\d+">(\d+)<\/td>/);
    const overall = ov ? parseInt(ov[1]!, 10) : 0;
    if (!name || overall === 0) continue;
    players.push({ pesdbId, name, position, club, nationality: nat, age, overall });
  }
  return players;
}

interface RawStats {
  pace: number; shooting: number; passing: number;
  dribbling: number; defending: number; physical: number;
  skills: string[];
}

function avg(...vals: (number | undefined)[]): number {
  const valid = vals.filter((v): v is number => v !== undefined && v > 0);
  return valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : 0;
}

function parseDetailPage(html: string): RawStats | null {
  const attr: Record<string, number> = {};
  for (const [, name, val] of html.matchAll(/<td[^>]*>([^<]{3,30})<\/td>\s*<td[^>]*>(\d+)<\/td>/g)) {
    attr[name!.trim()] = parseInt(val!, 10);
  }
  if (!Object.keys(attr).length) return null;

  const g = (k: string) => attr[k];
  const pace      = avg(g("Speed"), g("Acceleration"));
  const shooting  = avg(g("Finishing"), g("Kicking Power"), g("Heading"), g("Set Piece Taking"), g("Curl"));
  const passing   = avg(g("Low Pass"), g("Lofted Pass"));
  const dribbling = avg(g("Offensive Awareness"), g("Ball Control"), g("Dribbling"), g("Tight Possession"));
  const defending = avg(g("Defensive Awareness"), g("Tackling"), g("Aggression"), g("Defensive Engagement"));
  const physical  = avg(g("Physical Contact"), g("Jumping"), g("Balance"), g("Stamina"));

  if (!pace && !shooting && !dribbling) return null;

  const skills: string[] = [];
  for (const [, s] of html.matchAll(/class="skill[^"]*">([^<]+)<\/span>/g)) {
    if (s) skills.push(s.trim());
  }

  return { pace, shooting, passing, dribbling, defending, physical, skills };
}

// ── DB upsert ─────────────────────────────────────────────────────────────────

function norm(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

async function upsertPlayer(p: RawPlayer): Promise<void> {
  const externalId = `pesdb_${p.pesdbId}`;

  let [row] = await db.select({ id: playersTable.id }).from(playersTable).where(eq(playersTable.externalId, externalId));

  if (!row && p.name) {
    const lastName = p.name.split(" ").slice(-1)[0] ?? "";
    if (lastName.length > 2) {
      const candidates = await db.select({ id: playersTable.id, name: playersTable.name, club: playersTable.club })
        .from(playersTable).where(ilike(playersTable.name, `%${lastName}%`));
      const normName = norm(p.name);
      const normClub = norm(p.club).split(" ")[0] ?? "";
      for (const c of candidates) {
        if (norm(c.name) === normName && (normClub.length < 3 || norm(c.club).includes(normClub))) {
          row = c; break;
        }
      }
    }
  }

  let playerId: number;
  if (row) {
    await db.update(playersTable).set({ position: p.position, nationality: p.nationality || undefined, age: p.age ?? undefined, externalId, syncedAt: new Date() }).where(eq(playersTable.id, row.id));
    playerId = row.id;
  } else {
    const [ins] = await db.insert(playersTable).values({ name: p.name, club: p.club, position: p.position, nationality: p.nationality || null, age: p.age, externalId, syncedAt: new Date() }).onConflictDoNothing().returning({ id: playersTable.id });
    if (!ins) return;
    playerId = ins.id;
  }

  const [card] = await db.select({ id: playerCardsTable.id }).from(playerCardsTable).where(and(eq(playerCardsTable.playerId, playerId), eq(playerCardsTable.variant, "Base")));
  if (card) {
    await db.update(playerCardsTable).set({ overall: p.overall, source: "pesdb", updatedAt: new Date() }).where(eq(playerCardsTable.id, card.id));
  } else {
    await db.insert(playerCardsTable).values({ playerId, variant: "Base", overall: p.overall, source: "pesdb" }).onConflictDoNothing();
  }
}

// ── Phase 1 ───────────────────────────────────────────────────────────────────

async function runPhase1(fromPage: number, toPage?: number) {
  log(`Fase 1 iniciando — buscando página ${fromPage}…`);

  const firstHtml = await get(`${BASE}?all=1&featured=0&page=${fromPage}`);
  if (!firstHtml) throw new Error("Não conseguiu acessar pesdb.net após todas as tentativas.");

  const lastPage = toPage ?? parseLastPage(firstHtml);
  const total = lastPage - fromPage + 1;
  log(`Total: ${total} páginas (${fromPage}–${lastPage}), ~${total * 32} jogadores`);

  let pagesDone = 0;
  let playersSeen = 0;
  let upserted = 0;
  let errors = 0;

  const processRows = async (rows: RawPlayer[]) => {
    for (const p of rows) {
      try { await upsertPlayer(p); upserted++; }
      catch (e) { errors++; }
      playersSeen++;
    }
  };

  await processRows(parseListingRows(firstHtml));
  pagesDone++;
  process.stdout.write(`  Página ${fromPage + pagesDone - 1}/${lastPage} | jogadores: ${playersSeen} | erros: ${errors}\r`);
  await sleep(PAGE_DELAY);

  for (let page = fromPage + 1; page <= lastPage; page++) {
    const html = await get(`${BASE}?all=1&featured=0&page=${page}`);
    if (!html) {
      errors++;
      log(`  ⚠ Falha na página ${page}, pulando`);
      await sleep(PAGE_DELAY * 3);
      continue;
    }

    await processRows(parseListingRows(html));
    pagesDone++;

    const pct = Math.round((pagesDone / total) * 100);
    process.stdout.write(`  Página ${page}/${lastPage} (${pct}%) | jogadores: ${playersSeen} | upserted: ${upserted} | erros: ${errors}    \r`);
    await sleep(PAGE_DELAY);
  }

  process.stdout.write("\n");
  log(`✅ Fase 1 concluída: ${pagesDone} páginas, ${playersSeen} jogadores vistos, ${upserted} upserted, ${errors} erros`);
  log(`   Próximo passo: rode --phase=2 para buscar stats detalhadas`);
}

// ── Phase 2 ───────────────────────────────────────────────────────────────────

async function runPhase2(batchSize: number, startOffset: number) {
  // Count total pesdb players first
  const allPlayers = await db
    .select({ id: playersTable.id, externalId: playersTable.externalId })
    .from(playersTable)
    .where(like(playersTable.externalId, "pesdb_%"));

  const total = allPlayers.length;
  if (!total) { log("Fase 2 — nenhum jogador pesdb encontrado no banco."); return; }

  log(`Fase 2 iniciando — ${total} jogadores pesdb, lotes de ${batchSize}, offset inicial ${startOffset}`);

  let offset = startOffset;
  let totalProcessed = 0;
  let totalUpdated = 0;
  let totalErrors = 0;

  while (offset < total) {
    const players = allPlayers.slice(offset, offset + batchSize);
    if (!players.length) break;

    log(`  Lote: offset ${offset}–${offset + players.length - 1} (${Math.round((offset / total) * 100)}%)`);

    for (const player of players) {
      const pesdbId = player.externalId?.replace("pesdb_", "");
      if (!pesdbId) continue;

      const html = await get(`${BASE}?id=${pesdbId}`);
      if (!html) { totalErrors++; await sleep(DETAIL_DELAY); continue; }

      const stats = parseDetailPage(html);
      if (!stats) { totalErrors++; await sleep(DETAIL_DELAY); continue; }

      try {
        const [card] = await db.select({ id: playerCardsTable.id }).from(playerCardsTable)
          .where(and(eq(playerCardsTable.playerId, player.id), eq(playerCardsTable.variant, "Base")));

        if (card) {
          await db.update(playerCardsTable).set({
            pace: stats.pace, shooting: stats.shooting, passing: stats.passing,
            dribbling: stats.dribbling, defending: stats.defending, physical: stats.physical,
            skills: stats.skills,
            source: "pesdb", updatedAt: new Date(),
          }).where(eq(playerCardsTable.id, card.id));
          totalUpdated++;
        }
      } catch { totalErrors++; }

      totalProcessed++;
      process.stdout.write(
        `  ${totalProcessed}/${total} (${Math.round((totalProcessed / total) * 100)}%) | atualizados: ${totalUpdated} | erros: ${totalErrors} | próximo offset: ${offset + totalProcessed % batchSize || offset + batchSize}    \r`
      );
      await sleep(DETAIL_DELAY);
    }

    process.stdout.write("\n");
    offset += players.length;
    log(`  ✓ offset ${offset} | total atualizados: ${totalUpdated} | erros: ${totalErrors}`);
    log(`  (se precisar retomar: --phase=2 --offset=${offset} --limit=${batchSize})`);
  }

  log(`✅ Fase 2 completa! ${totalProcessed} processados, ${totalUpdated} atualizados, ${totalErrors} erros.`);
}

// ── Entry point ───────────────────────────────────────────────────────────────

log("═══════════════════════════════════════════════");
log("  pesdb.net import — APOLO GAMES");
log("═══════════════════════════════════════════════");

if (PHASE_ONLY === 2) {
  await runPhase2(P2_LIMIT, P2_OFFSET);
} else {
  await runPhase1(FROM_PAGE, TO_PAGE);
}

process.exit(0);

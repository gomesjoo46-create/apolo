/**
 * pesdb.net scraper — imports eFootball player data into the DB.
 *
 * Phase 1: Scrape listing pages (~795 pages, ~25 K players).
 *          Upserts players with real eFootball positions + overall, creates Base cards.
 *
 * Phase 2: Scrape individual player pages for detailed stats.
 *          Updates Base cards with real pace/shooting/… + skills.
 *
 * Stat mapping (pesdb individual attributes → 6-stat schema):
 *   pace      = avg(Speed, Acceleration)
 *   shooting  = avg(Finishing, KickingPower, Heading, SetPieceTaking, Curl)
 *   passing   = avg(LowPass, LoftedPass)
 *   dribbling = avg(OffensiveAwareness, BallControl, Dribbling, TightPossession)
 *   defending = avg(DefensiveAwareness, Tackling, Aggression, DefensiveEngagement)
 *   physical  = avg(PhysicalContact, Jumping, Balance, Stamina)
 */

import { db, playersTable, playerCardsTable } from "@workspace/db";
import { eq, and, ilike, like } from "drizzle-orm";

const BASE = "https://www.pesdb.net/efootball/";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";
const PAGE_DELAY = 500;   // ms between listing page fetches
const DETAIL_DELAY = 800; // ms between individual page fetches
const RATE_LIMIT_MSG = "making requests too quickly";

// ── In-memory progress state ────────────────────────────────────────────────

export interface ScrapeStatus {
  phase: 1 | 2 | 0;
  running: boolean;
  pagesTotal: number;
  pagesDone: number;
  playersSeen: number;
  playersUpserted: number;
  cardsCreated: number;
  cardsUpdated: number;
  errors: number;
  lastError: string;   // only real failures (DB errors, parse errors)
  statusMsg: string;   // informational (rate limit waits, current page, etc.)
  startedAt: string;
  phase2Offset: number; // last processed offset for Phase 2 resumption
}

export const status: ScrapeStatus = {
  phase: 0,
  running: false,
  pagesTotal: 0,
  pagesDone: 0,
  playersSeen: 0,
  playersUpserted: 0,
  cardsCreated: 0,
  cardsUpdated: 0,
  errors: 0,
  lastError: "",
  statusMsg: "",
  startedAt: "",
  phase2Offset: 0,
};

// ── HTTP helpers ────────────────────────────────────────────────────────────

async function get(url: string, retries = 4): Promise<string | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": UA,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.5",
        },
        signal: AbortSignal.timeout(25_000),
        redirect: "follow",
      });

      if (res.status === 429 || res.status === 503) {
        const wait = (attempt + 1) * 30_000;
        await sleepWithCountdown(wait, `Rate limit (${res.status})`);
        continue;
      }

      if (!res.ok) return null;

      const text = await res.text();

      // pesdb returns 200 with a plain text rate-limit message
      if (text.toLowerCase().includes(RATE_LIMIT_MSG)) {
        const wait = (attempt + 1) * 45_000;
        await sleepWithCountdown(wait, "Rate limit do pesdb");
        continue;
      }

      return text;
    } catch (e) {
      if (attempt === retries) return null;
      await sleep(5_000 * (attempt + 1));
    }
  }
  return null;
}

function sleep(ms: number) {
  return new Promise<void>(r => setTimeout(r, ms));
}

/** Sleep with live countdown in status.statusMsg. */
async function sleepWithCountdown(totalMs: number, label: string) {
  const step = 2_000;
  let remaining = totalMs;
  while (remaining > 0) {
    const secs = Math.ceil(remaining / 1000);
    status.statusMsg = `${label} — continuando em ${secs}s…`;
    await sleep(Math.min(step, remaining));
    remaining -= step;
  }
  status.statusMsg = "";
}

// ── HTML parsing ─────────────────────────────────────────────────────────────

interface RawPlayer {
  pesdbId: string;
  name: string;
  position: string; // real eFootball code (RWF, CMF, etc.)
  club: string;
  nationality: string;
  age: number | null;
  overall: number;
}

function parseLastPage(html: string): number {
  // pesdb shows "page=795" in last page link
  const all = [...html.matchAll(/page=(\d+)/g)].map(m => parseInt(m[1]!, 10));
  return all.length ? Math.max(...all) : 1;
}

function parseListingRows(html: string): RawPlayer[] {
  const players: RawPlayer[] = [];
  // Match full <tr> blocks containing player rows
  const rows = [...html.matchAll(/<tr><td class="pos[A-Z]+">.*?<\/tr>/gs)];

  for (const [row] of rows) {
    // ID + name
    const idName = row.match(/href="\.\/\?id=(\d+)">([^<]+)<\/a>/);
    if (!idName) continue;
    const pesdbId = idName[1]!;
    const name = idName[2]!.trim();

    // Position abbreviation (from div text, not title — more reliable)
    const posDiv = row.match(/<div[^>]*>([A-Z]+)<\/div>/);
    const position = posDiv ? posDiv[1]! : "CM";

    // Club (first club_team anchor)
    const club = row.match(/club_team[^>]+>([^<]+)<\/a>/)?.[1]?.trim() ?? "";

    // Nationality
    const nat = row.match(/nationality[^>]+>([^<]+)<\/a>/)?.[1]?.trim() ?? "";

    // Overall (td with class selected)
    const ov = row.match(/class="selected c\d+">(\d+)<\/td>/);
    const overall = ov ? parseInt(ov[1]!, 10) : 0;
    if (!overall || overall < 1 || overall > 120) continue; // skip invalid rows

    // Age (3rd bare <td>NUMBER</td>)
    const tds = [...row.matchAll(/<td>(\d+)<\/td>/g)];
    const age = tds[2] ? parseInt(tds[2][1]!, 10) : null;

    players.push({ pesdbId, name, position, club, nationality: nat, age: Number.isNaN(age) ? null : age, overall });
  }
  return players;
}

interface DetailedStats {
  pace: number; shooting: number; passing: number;
  dribbling: number; defending: number; physical: number;
  skills: string[];
}

function parseStat(html: string, id: string): number {
  const m = html.match(new RegExp(`id="${id}">(\\d+)<`));
  return m ? parseInt(m[1]!, 10) : 0;
}

function avg(...nums: number[]): number {
  const valid = nums.filter(n => n > 0);
  if (!valid.length) return 0;
  return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
}

function parseDetailPage(html: string): DetailedStats | null {
  const speed        = parseStat(html, "a20");
  const accel        = parseStat(html, "a21");
  const finishing    = parseStat(html, "a7");
  const kickPow      = parseStat(html, "a22");
  const heading      = parseStat(html, "a8");
  const setPiece     = parseStat(html, "a9");
  const curl         = parseStat(html, "a10");
  const lowPass      = parseStat(html, "a5");
  const loftedPass   = parseStat(html, "a6");
  const offAware     = parseStat(html, "a1");
  const ballCtrl     = parseStat(html, "a2");
  const dribble      = parseStat(html, "a3");
  const tightPoss    = parseStat(html, "a4");
  const defAware     = parseStat(html, "a11");
  const tackling     = parseStat(html, "a12");
  const aggression   = parseStat(html, "a13");
  const defEngage    = parseStat(html, "a14");
  const physContact  = parseStat(html, "a24");
  const jumping      = parseStat(html, "a23");
  const balance      = parseStat(html, "a25");
  const stamina      = parseStat(html, "a26");

  // Sanity check — page loaded correctly
  if (speed === 0 && accel === 0 && finishing === 0) return null;

  const pace      = avg(speed, accel);
  const shooting  = avg(finishing, kickPow, heading, setPiece, curl);
  const passing   = avg(lowPass, loftedPass);
  const dribbling = avg(offAware, ballCtrl, dribble, tightPoss);
  const defending = avg(defAware, tackling, aggression, defEngage);
  const physical  = avg(physContact, jumping, balance, stamina);

  // Skills: single-td rows with only text (3–40 chars), no numbers
  const skills: string[] = [];
  const skillRe = /<tr><td>([A-Za-z][A-Za-z\s\-']{2,38})<\/td><\/tr>/g;
  for (const [, sk] of html.matchAll(skillRe)) {
    const s = sk!.trim();
    if (s && !s.includes("Playing") && !s.includes("Standard") && s.length > 2) {
      skills.push(s);
    }
  }

  return { pace, shooting, passing, dribbling, defending, physical, skills };
}

// ── Name normalisation (for dedup matching) ──────────────────────────────────

function norm(s: string): string {
  return s.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ── Core upsert logic ────────────────────────────────────────────────────────

async function upsertPlayer(p: RawPlayer): Promise<void> {
  const externalId = `pesdb_${p.pesdbId}`;

  // 1. Try exact pesdb external_id match (idempotent on re-run)
  let [row] = await db
    .select({ id: playersTable.id })
    .from(playersTable)
    .where(eq(playersTable.externalId, externalId));

  // 2. Try name + club match (catches existing api-football players)
  if (!row && p.name) {
    const lastName = p.name.split(" ").slice(-1)[0] ?? "";
    if (lastName.length > 2) {
      const candidates = await db
        .select({ id: playersTable.id, name: playersTable.name, club: playersTable.club })
        .from(playersTable)
        .where(ilike(playersTable.name, `%${lastName}%`));

      const normName = norm(p.name);
      const normClub = norm(p.club).split(" ")[0] ?? "";

      for (const c of candidates) {
        if (
          norm(c.name) === normName &&
          (normClub.length < 3 || norm(c.club).includes(normClub))
        ) {
          row = c;
          break;
        }
      }
    }
  }

  let playerId: number;

  if (row) {
    // Update: fix position, nationality, age, and record pesdb external_id
    await db
      .update(playersTable)
      .set({
        position: p.position,
        nationality: p.nationality || undefined,
        age: p.age ?? undefined,
        externalId,
        syncedAt: new Date(),
      })
      .where(eq(playersTable.id, row.id));
    playerId = row.id;
  } else {
    const [ins] = await db
      .insert(playersTable)
      .values({
        name: p.name,
        club: p.club,
        position: p.position,
        nationality: p.nationality || null,
        age: p.age,
        externalId,
        syncedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: playersTable.id });
    if (!ins) return; // conflict, already inserted
    playerId = ins.id;
  }

  status.playersUpserted++;

  // Base card: check if exists
  const [card] = await db
    .select({ id: playerCardsTable.id })
    .from(playerCardsTable)
    .where(and(eq(playerCardsTable.playerId, playerId), eq(playerCardsTable.variant, "Base")));

  if (card) {
    await db
      .update(playerCardsTable)
      .set({ overall: p.overall, source: "pesdb", updatedAt: new Date() })
      .where(eq(playerCardsTable.id, card.id));
    status.cardsUpdated++;
  } else {
    await db
      .insert(playerCardsTable)
      .values({ playerId, variant: "Base", overall: p.overall, source: "pesdb" })
      .onConflictDoNothing();
    status.cardsCreated++;
  }
}

// ── Phase 1 ──────────────────────────────────────────────────────────────────

export async function startPhase1(fromPage = 1, toPage?: number): Promise<void> {
  if (status.running) return;
  Object.assign(status, {
    phase: 1, running: true, pagesTotal: 0, pagesDone: 0,
    playersSeen: 0, playersUpserted: 0, cardsCreated: 0, cardsUpdated: 0,
    errors: 0, lastError: "", statusMsg: "", startedAt: new Date().toISOString(),
  });

  try {
    // Fetch first page to determine total pages
    const firstHtml = await get(`${BASE}?all=1&featured=0&page=${fromPage}`);
    if (!firstHtml) throw new Error("Could not reach pesdb.net");

    const lastPage = toPage ?? parseLastPage(firstHtml);
    status.pagesTotal = lastPage - fromPage + 1;

    // Process first page
    const firstRows = parseListingRows(firstHtml);
    status.playersSeen += firstRows.length;
    for (const p of firstRows) {
      if (!status.running) break;
      try { await upsertPlayer(p); } catch (e) {
        status.errors++;
        status.lastError = e instanceof Error ? e.message : String(e);
      }
    }
    status.pagesDone++;
    await sleep(PAGE_DELAY);

    // Process remaining pages
    for (let page = fromPage + 1; page <= lastPage; page++) {
      if (!status.running) break;

      status.statusMsg = `Buscando página ${page} de ${lastPage}…`;
      const html = await get(`${BASE}?all=1&featured=0&page=${page}`);
      if (!html) { status.errors++; status.lastError = `Falha ao buscar página ${page}`; await sleep(PAGE_DELAY * 3); continue; }

      const rows = parseListingRows(html);
      status.playersSeen += rows.length;

      for (const p of rows) {
        if (!status.running) break;
        try { await upsertPlayer(p); } catch (e) {
          status.errors++;
          status.lastError = e instanceof Error ? e.message : String(e);
        }
      }

      status.pagesDone++;
      await sleep(PAGE_DELAY);
    }
  } catch (e) {
    status.lastError = e instanceof Error ? e.message : String(e);
    status.errors++;
  } finally {
    status.running = false;
  }
}

// ── Phase 2 (batched — call repeatedly) ──────────────────────────────────────

export interface Phase2Result {
  processed: number;
  updated: number;
  errors: number;
  hasMore: boolean;
  nextOffset: number;
}

export async function runPhase2Batch(limit = 100, offset = 0): Promise<Phase2Result> {
  const players = await db
    .select({ id: playersTable.id, externalId: playersTable.externalId })
    .from(playersTable)
    .where(like(playersTable.externalId, "pesdb_%"))
    .limit(limit)
    .offset(offset);

  let processed = 0;
  let updated = 0;
  let errors = 0;

  for (const player of players) {
    const pesdbId = player.externalId?.replace("pesdb_", "");
    if (!pesdbId) continue;

    const html = await get(`${BASE}?id=${pesdbId}`);
    if (!html) { errors++; await sleep(DETAIL_DELAY); continue; }

    const stats = parseDetailPage(html);
    if (!stats) { errors++; await sleep(DETAIL_DELAY); continue; }

    try {
      await db
        .update(playerCardsTable)
        .set({
          pace: stats.pace || undefined,
          shooting: stats.shooting || undefined,
          passing: stats.passing || undefined,
          dribbling: stats.dribbling || undefined,
          defending: stats.defending || undefined,
          physical: stats.physical || undefined,
          skills: stats.skills.length > 0 ? stats.skills : undefined,
          source: "pesdb",
          updatedAt: new Date(),
        })
        .where(and(
          eq(playerCardsTable.playerId, player.id),
          eq(playerCardsTable.variant, "Base"),
        ));
      updated++;
    } catch (e) {
      errors++;
      status.lastError = e instanceof Error ? e.message : String(e);
    }

    processed++;
    await sleep(DETAIL_DELAY);
  }

  const nextOffset = offset + processed;
  status.phase2Offset = nextOffset;

  return { processed, updated, errors, hasMore: players.length === limit, nextOffset };
}

export function stopScrape(): void {
  status.running = false;
}

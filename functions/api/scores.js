// Global leaderboard. GET /api/scores?period=all|week|chips[&player=id]  POST /api/scores  PUT /api/scores
// Binding: DB (D1, schema in schema.sql).

const LIMIT = 25;
const WEEK = 7 * 24 * 3600 * 1000;

// Highest legal value for each scorecard box, and the fixed points of the lower boxes.
const UPPER_MAX = { fifteens: 16, pairs: 12, runs: 12, flushNobs: 6 };
const LOWER_POINTS = { fifteenSix: 15, doubleRun: 20, twelvePlus: 25, fifteenEight: 25, pairRoyal: 30, sixteenPlus: 40, fiveRun: 50 };

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
});

// Check a finished scorecard and return its total, or null if it can't be real.
function checkSheet(sheet) {
  if (!sheet || typeof sheet !== "object") return null;
  const ok = (v) => Number.isInteger(v) && v >= 0;
  let upper = 0, lower = 0;
  for (const [id, max] of Object.entries(UPPER_MAX)) {
    const v = sheet[id];
    if (!ok(v) || v > max) return null;
    upper += v;
  }
  const fc = sheet.fullCount;
  if (!ok(fc) || fc > 29 || fc === 19 || fc === 25 || fc === 26 || fc === 27) return null;
  lower += fc;
  for (const [id, pts] of Object.entries(LOWER_POINTS)) {
    const v = sheet[id];
    if (v !== 0 && v !== pts && v !== pts * 2) return null;
    lower += v;
  }
  return upper + (upper >= 14 ? 30 : 0) + lower;
}

const MAX_CHIPS = 100000000;
const cleanChips = (c) => (Number.isInteger(c) && c >= 0 && c <= MAX_CHIPS ? c : null);

// Remember the player's name and current bankroll for the Chip count board.
async function upsertPlayer(db, player, name, chips, now) {
  if (chips === null) {
    await db.prepare(`UPDATE players SET name = ?2, updated = ?3 WHERE player = ?1`).bind(player, name, now).run();
    return;
  }
  await db.prepare(
    `INSERT INTO players (player, name, chips, updated) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(player) DO UPDATE SET name = excluded.name, chips = excluded.chips, updated = excluded.updated`
  ).bind(player, name, chips, now).run();
}

async function chipBoard(db, player) {
  const { results } = await db.prepare(`SELECT name, chips FROM players ORDER BY chips DESC, updated ASC LIMIT ${LIMIT}`).all();
  let you = null;
  if (player) {
    const me = await db.prepare(`SELECT chips FROM players WHERE player = ?1`).bind(player).first();
    if (me) {
      const above = await db.prepare(`SELECT COUNT(*) AS n FROM players WHERE chips > ?1`).bind(me.chips).first();
      you = { chips: me.chips, rank: (above?.n || 0) + 1 };
    }
  }
  const n = await db.prepare(`SELECT COUNT(*) AS n FROM players`).first();
  return { period: "chips", top: results, you, players: n?.n || 0 };
}

function cleanName(s) {
  if (typeof s !== "string") return "";
  return s.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
}

async function board(db, since) {
  const { results } = await db.prepare(
    `SELECT name, score, created FROM (
       SELECT name, score, created, ROW_NUMBER() OVER (PARTITION BY player ORDER BY score DESC, created ASC) AS rn
       FROM scores WHERE created >= ?1)
     WHERE rn = 1 ORDER BY score DESC, created ASC LIMIT ${LIMIT}`
  ).bind(since).all();
  return results;
}

async function rankOf(db, score, since) {
  const row = await db.prepare(
    `SELECT COUNT(*) AS n FROM (SELECT player, MAX(score) AS best FROM scores WHERE created >= ?1 GROUP BY player) WHERE best > ?2`
  ).bind(since, score).first();
  return (row?.n || 0) + 1;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (url.searchParams.get("period") === "chips") return json(await chipBoard(env.DB, url.searchParams.get("player")));
  const week = url.searchParams.get("period") === "week";
  const since = week ? Date.now() - WEEK : 0;
  const top = await board(env.DB, since);
  const player = url.searchParams.get("player");
  let you = null;
  if (player) {
    const best = await env.DB.prepare(`SELECT MAX(score) AS best FROM scores WHERE player = ?1 AND created >= ?2`).bind(player, since).first();
    if (best && best.best != null) you = { best: best.best, rank: await rankOf(env.DB, best.best, since) };
  }
  const players = await env.DB.prepare(`SELECT COUNT(DISTINCT player) AS n FROM scores WHERE created >= ?1`).bind(since).first();
  return json({ period: week ? "week" : "all", top, you, players: players?.n || 0 });
}

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad json" }, 400); }
  const player = typeof body.player === "string" && /^[a-z0-9-]{8,64}$/i.test(body.player) ? body.player : null;
  const name = cleanName(body.name);
  if (!player || !name) return json({ error: "player and name required" }, 400);
  const score = checkSheet(body.sheet);
  if (score === null || score !== body.score) return json({ error: "scorecard doesn't add up" }, 400);

  const now = Date.now();
  const last = await env.DB.prepare(`SELECT MAX(created) AS t FROM scores WHERE player = ?1`).bind(player).first();
  if (last?.t && now - last.t < 20000) return json({ error: "too fast" }, 429);

  await env.DB.prepare(`INSERT INTO scores (player, name, score, created) VALUES (?1, ?2, ?3, ?4)`).bind(player, name, score, now).run();
  // Keep the player's name the same on all their scores.
  await env.DB.prepare(`UPDATE scores SET name = ?1 WHERE player = ?2`).bind(name, player).run();
  await upsertPlayer(env.DB, player, name, cleanChips(body.chips), now);
  return json({
    ok: true,
    rank: { all: await rankOf(env.DB, score, 0), week: await rankOf(env.DB, score, now - WEEK) },
  });
}

// Rename and/or report the current chip count without submitting a score.
export async function onRequestPut({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad json" }, 400); }
  const name = cleanName(body.name);
  const player = typeof body.player === "string" && /^[a-z0-9-]{8,64}$/i.test(body.player) ? body.player : null;
  if (!player || !name) return json({ error: "player and name required" }, 400);
  await env.DB.prepare(`UPDATE scores SET name = ?1 WHERE player = ?2`).bind(name, player).run();
  await upsertPlayer(env.DB, player, name, cleanChips(body.chips), Date.now());
  return json({ ok: true });
}

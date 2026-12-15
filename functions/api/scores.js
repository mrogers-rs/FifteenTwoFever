// Global leaderboard. GET /api/scores?period=all|week[&player=id]  POST /api/scores  PUT /api/scores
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
    if (v !== 0 && v !== pts) return null;
    lower += v;
  }
  return upper + (upper >= 14 ? 30 : 0) + lower;
}

function cleanName(s) {
  if (typeof s !== "string") return "";
  return s.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
}

// Top games, every game counted (a player can hold several spots). mine flags the asking player's games.
async function board(db, since, player) {
  const { results } = await db.prepare(
    `SELECT name, score, created, (player = ?2) AS mine FROM scores WHERE created >= ?1
     ORDER BY score DESC, created ASC LIMIT ${LIMIT}`
  ).bind(since, player || "").all();
  return results.map((r) => ({ name: r.name, score: r.score, created: r.created, mine: !!r.mine }));
}

// Where a score would place among all games.
async function rankOf(db, score, since) {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM scores WHERE created >= ?1 AND score > ?2`).bind(since, score).first();
  return (row?.n || 0) + 1;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const week = url.searchParams.get("period") === "week";
  const since = week ? Date.now() - WEEK : 0;
  const player = url.searchParams.get("player");
  const top = await board(env.DB, since, player);
  let you = null;
  if (player) {
    const best = await env.DB.prepare(`SELECT MAX(score) AS best, COUNT(*) AS games FROM scores WHERE player = ?1 AND created >= ?2`).bind(player, since).first();
    if (best && best.best != null) you = { best: best.best, games: best.games, rank: await rankOf(env.DB, best.best, since) };
  }
  const counts = await env.DB.prepare(`SELECT COUNT(DISTINCT player) AS players, COUNT(*) AS games FROM scores WHERE created >= ?1`).bind(since).first();
  return json({ period: week ? "week" : "all", top, you, players: counts?.players || 0, games: counts?.games || 0 });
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
  return json({
    ok: true,
    rank: { all: await rankOf(env.DB, score, 0), week: await rankOf(env.DB, score, now - WEEK) },
  });
}

// Rename without submitting a score.
export async function onRequestPut({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad json" }, 400); }
  const name = cleanName(body.name);
  const player = typeof body.player === "string" && /^[a-z0-9-]{8,64}$/i.test(body.player) ? body.player : null;
  if (!player || !name) return json({ error: "player and name required" }, 400);
  await env.DB.prepare(`UPDATE scores SET name = ?1 WHERE player = ?2`).bind(name, player).run();
  return json({ ok: true });
}

// Simulates full games with a sensible strategy, to tune points and payouts.
// node tools/simulate.js [games] [cuts]   (cuts = 1 or 2)
const C = require("../public/scoring.js");
const GAMES = Number(process.argv[2] || 2000), CUTS = Number(process.argv[3] || 2), PAPA = Number(process.argv[4] || 0); // PAPA: chance per hand of the Magic Flip
const SAMPLES = 40;

// What keeping a box open is worth, roughly, early in the game.
const W = { fifteens: 5, pairs: 3, runs: 3, flushNobs: 0.5, fullCount: 8, fifteenSix: 11, doubleRun: 14, twelvePlus: 17,
  fifteenEight: 16, pairRoyal: 16, sixteenPlus: 13, fiveRun: 4 };

function handValue(c, open, turnsLeft, call) {
  if (call) return C.boxMade(call, c) ? C.BOX[call].points * 2 : -C.BOX[call].points;
  const k = Math.max(0, (turnsLeft - 1) / 11);
  let best = -1e9;
  for (const b of open) best = Math.max(best, C.boxScore(b, c, false) - W[b] * k);
  return best;
}
function bestCut(hand, cuts, open, turnsLeft, call) {
  let best = null;
  for (const cut of cuts) {
    const c = C.count(hand, cut);
    const v = handValue(c, open, turnsLeft, call);
    if (!best || v > best.v) best = { v, c, cut };
  }
  return best;
}
function estimate(held, deck, draw, open, turnsLeft, call) {
  const need = draw ? 4 - held.length : 0;
  let tot = 0;
  const d = deck.slice(), n = d.length;
  for (let s = 0; s < SAMPLES; s++) {
    for (let i = 0; i < need + CUTS; i++) { const j = i + Math.floor(Math.random() * (n - i)); [d[i], d[j]] = [d[j], d[i]]; }
    tot += bestCut(held.concat(d.slice(0, need)), d.slice(need, need + CUTS), open, turnsLeft, call).v;
  }
  return tot / SAMPLES;
}
function chooseHold(hand, deck, open, turnsLeft, call) {
  let best = null;
  for (let m = 0; m < 16; m++) {
    const held = hand.filter((_, i) => m & (1 << i));
    const v = estimate(held, deck, m !== 15, open, turnsLeft, call);
    if (!best || v > best.v) best = { v, m };
  }
  return best.m;
}
function chance(box, hand, deck, m) {
  const held = hand.filter((_, i) => m & (1 << i));
  const need = 4 - held.length;
  let made = 0;
  const d = deck.slice(), n = d.length;
  for (let s = 0; s < 150; s++) {
    for (let i = 0; i < need + CUTS; i++) { const j = i + Math.floor(Math.random() * (n - i)); [d[i], d[j]] = [d[j], d[i]]; }
    const h = held.concat(d.slice(0, need));
    if (d.slice(need, need + CUTS).some((cut) => C.boxMade(box, C.count(h, cut)))) made++;
  }
  return made / 150;
}

function game() {
  const sheet = {};
  let calls = 0, callsMade = 0, j29 = 0;
  for (let t = 0; t < 12; t++) {
    const turnsLeft = 12 - t;
    const open = C.BOXES.map((b) => b.id).filter((id) => typeof sheet[id] !== "number");
    const deck = C.shuffle(C.newDeck());
    let hand = deck.splice(0, 4);
    let call = null;
    // Call a shot when the best open lower box is 50%+ to make (with two draws, estimated as one draw + a bit).
    let m = chooseHold(hand, deck, open, turnsLeft, null);
    let bestP = 0;
    for (const id of open) {
      const b = C.BOX[id];
      if (!b.points) continue;
      const mm = chooseHold(hand, deck, [id], 1, null);
      const p = chance(id, hand, deck, mm);
      if (p >= 0.5 && p * b.points > bestP) { bestP = p * b.points; call = id; }
    }
    if (call) { calls++; m = chooseHold(hand, deck, open, turnsLeft, call); }
    for (let draw = 0; draw < 2 && m !== 15; draw++) {
      hand = hand.map((c, i) => (m & (1 << i) ? c : deck.shift()));
      if (draw === 0) m = chooseHold(hand, deck, open, turnsLeft, call);
    }
    // Papa Doc's Magic Flip: the best card left in the deck becomes the cut.
    const papa = Math.random() < PAPA;
    const cuts = papa ? deck : deck.splice(0, CUTS);
    const { c } = bestCut(hand, cuts, open, turnsLeft, call);
    if (c.total === 29) j29++;
    let box = call;
    if (!box) {
      const k = Math.max(0, (turnsLeft - 1) / 11);
      let bv = -1e9;
      for (const id of open) { const v = C.boxScore(id, c, false) - W[id] * k; if (v > bv) { bv = v; box = id; } }
    }
    sheet[box] = C.boxScore(box, c, box === call);
    if (call && sheet[box] > 0) callsMade++;
  }
  return { sheet, total: C.totals(sheet), calls, callsMade, j29 };
}

const scores = [], made = {}, avg = {};
let calls = 0, callsMade = 0, bonus = 0, j29 = 0;
C.BOXES.forEach((b) => { made[b.id] = 0; avg[b.id] = 0; });
for (let g = 0; g < GAMES; g++) {
  const r = game();
  scores.push(r.total.total);
  calls += r.calls; callsMade += r.callsMade; j29 += r.j29;
  if (r.total.bonus) bonus++;
  for (const b of C.BOXES) { avg[b.id] += r.sheet[b.id]; if (r.sheet[b.id] > 0) made[b.id]++; }
}
scores.sort((a, b) => a - b);
const mean = scores.reduce((a, b) => a + b, 0) / GAMES;
const q = (p) => scores[Math.floor(p * (GAMES - 1))];
console.log(`cuts=${CUTS} games=${GAMES} mean=${mean.toFixed(1)} p10=${q(.1)} p25=${q(.25)} p50=${q(.5)} p75=${q(.75)} p90=${q(.9)} p97=${q(.97)}`);
console.log(`calls/game=${(calls / GAMES).toFixed(2)} made=${(callsMade / Math.max(1, calls) * 100).toFixed(0)}% bonus=${(bonus / GAMES * 100).toFixed(0)}% 29s=${j29}`);
const ret = scores.reduce((a, s) => a + C.payout(s), 0) / GAMES;
console.log(`chips back per 100 with current payouts: ${ret.toFixed(1)}`);
for (const b of C.BOXES) console.log(`  ${b.id.padEnd(13)} avg ${(avg[b.id] / GAMES).toFixed(1).padStart(5)}  made ${(made[b.id] / GAMES * 100).toFixed(0)}%`);
require("fs").writeFileSync(`/tmp/scores-${CUTS}-${PAPA}.json`, JSON.stringify(scores));

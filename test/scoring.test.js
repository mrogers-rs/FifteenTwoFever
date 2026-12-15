// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const C = require("../public/scoring.js");

// "5H" style -> card. Suits: S H D C.
const card = (t) => ({ r: { A: 1, J: 11, Q: 12, K: 13 }[t.slice(0, -1)] || Number(t.slice(0, -1)), s: "SHDC".indexOf(t.slice(-1)) });
const hand = (s) => s.split(" ").map(card);
const cnt = (h, cut) => C.count(hand(h), card(cut));

test("29 hand", () => {
  const c = cnt("5S 5H 5D JC", "5C");
  assert.equal(c.fifteens, 16);
  assert.equal(c.pairs, 12);
  assert.equal(c.nobs, 1);
  assert.equal(c.total, 29);
});

test("28 hand (jack not nobs)", () => {
  assert.equal(cnt("5S 5H 5D JS", "5C").total, 28);
});

test("zero hand", () => {
  const c = cnt("2S 4H 6D 8C", "KS");
  assert.equal(c.total, 0);
  assert.deepEqual(C.sayCount(c), ["Nineteen. Nothing there"]);
});

test("fifteen-two, fifteen-four and a pair is six", () => {
  const c = cnt("5S 5H 2D 9C", "KS");
  // 5+K, 5+K, 5+... 2+... : 5S+KS, 5H+KS = 2 fifteens; pair of 5s
  assert.equal(c.fifteens, 4);
  assert.equal(c.pairs, 2);
  assert.equal(c.total, 6);
  assert.deepEqual(C.sayCount(c), ["fifteen-two", "fifteen-four", "and a pair is six"]);
});

test("double run of three", () => {
  const c = cnt("3S 4H 4D 5C", "KS");
  assert.equal(c.runs, 6);
  assert.equal(c.pairs, 2);
  assert.ok(C.boxMade("doubleRun", c));
});

test("double-double run", () => {
  const c = cnt("3S 3H 4D 4C", "5S");
  assert.equal(c.runs, 12);
  assert.equal(c.pairs, 4);
});

test("triple run", () => {
  const c = cnt("7S 7H 7D 8C", "9S");
  assert.equal(c.runs, 9);
  assert.equal(c.pairs, 6);
  assert.ok(C.boxMade("pairRoyal", c));
});

test("five-card run and 4-card flush", () => {
  const c = cnt("AH 2H 3H 4H", "5S");
  assert.equal(c.runs, 5);
  assert.equal(c.flush, 4);
  assert.equal(c.runLen, 5);
  assert.ok(C.boxMade("fiveRun", c));
  // 1+2+3+4+5 = 15
  assert.equal(c.fifteens, 2);
  assert.equal(c.total, 11);
});

test("five-card flush and nobs", () => {
  const c = cnt("JH 2H 4H 6H", "8H");
  assert.equal(c.flush, 5);
  assert.equal(c.nobs, 1);
});

test("run wraps no aces high", () => {
  assert.equal(cnt("QS KH AD 2C", "9S").runs, 0);
});

test("4 5 5 6 6 style hand", () => {
  // 4 5 5 6 6: double-double run of 3 = 12, two pairs = 4, fifteens: 4+5+6 x4 = 8, 5+... = 16+? -> 24
  assert.equal(cnt("4S 5H 5D 6C", "6S").total, 24);
});

test("box scores and called shots", () => {
  const c = cnt("5S 5H JD QC", "KS"); // fifteens 12, pair 2, run J-Q-K 3 = 17
  assert.equal(c.total, 17);
  assert.equal(C.boxScore("fifteenSix", c), 15);
  assert.equal(C.boxScore("fifteenSix", c, true), 30);
  assert.equal(C.boxScore("twelvePlus", c), 25);
  assert.equal(C.boxScore("sixteenPlus", c), 40);
  assert.equal(C.boxScore("pairRoyal", c), 0);
  assert.equal(C.boxScore("fullCount", c), 17);
});

test("totals with upper bonus", () => {
  const t = C.totals({ fifteens: 6, pairs: 4, runs: 3, flushNobs: 1, fullCount: 10, fiveRun: 0 });
  assert.equal(t.upper, 14);
  assert.equal(t.bonus, 30);
  assert.equal(t.total, 54);
  assert.equal(C.totals({ fifteens: 13 }).bonus, 0);
});

test("payouts", () => {
  assert.equal(C.payout(159), 0);
  assert.equal(C.payout(160), 50);
  assert.equal(C.payout(190), 100);
  assert.equal(C.payout(249), 150);
  assert.equal(C.payout(289), 300);
  assert.equal(C.payout(290), 750);
});

test("Papa Doc picks the best cut", () => {
  const held = hand("5S 5H 5D JC");
  const deck = C.newDeck().filter((c) => !held.some((h) => h.r === c.r && h.s === c.s));
  const best = C.bestCut(held, deck, C.BOXES.map((b) => b.id), null);
  assert.deepEqual(best, card("5C")); // the 29
  // With a called shot he picks a card that makes it.
  const pick = C.bestCut(hand("3S 4H 4D KC"), [card("9C"), card("5S"), card("QH")], ["fullCount", "doubleRun"], "doubleRun");
  assert.deepEqual(pick, card("5S"));
});

test("odds are probabilities", () => {
  const deck = C.newDeck().filter((c) => !(c.r === 5));
  const o = C.odds(hand("5S 5H"), deck.concat(hand("5D 5C")), true, 500);
  assert.equal(o.fullCount.chance, 1);
  for (const k in o) assert.ok(o[k].chance >= 0 && o[k].chance <= 1);
  assert.ok(o.fifteenSix.chance > 0.3);
});

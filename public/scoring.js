// Fifteen-Two Fever scoring engine: standard cribbage hand counting plus the scorecard boxes.
// A card is { r: 1..13, s: 0..3 } (r 1 = ace, 11 = jack; s 0 spades, 1 hearts, 2 diamonds, 3 clubs).
// Works as a browser script (window.Crib), in a worker (self.Crib) and in Node (module.exports).
(function (root) {
  "use strict";

  const RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const SUITS = ["♠", "♥", "♦", "♣"];
  const SUIT_NAMES = ["spades", "hearts", "diamonds", "clubs"];
  const value = (c) => Math.min(c.r, 10);

  function newDeck() {
    const d = [];
    for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) d.push({ r, s });
    return d;
  }

  function shuffle(a, rnd = Math.random) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Count a hand: held is the 4 kept cards, cut is the 5th.
  // Returns the parts, the total, and the steps used to say the count out loud.
  function count(held, cut) {
    const all = held.concat([cut]);
    const steps = []; // { kind, idx: [indexes into all], pts, total }

    // Fifteens: every combination of cards totalling 15.
    let fifteens = 0;
    for (let m = 1; m < 32; m++) {
      let sum = 0;
      const idx = [];
      for (let i = 0; i < 5; i++) if (m & (1 << i)) { sum += value(all[i]); idx.push(i); }
      if (sum === 15) { fifteens += 2; steps.push({ kind: "fifteen", idx, pts: 2 }); }
    }

    // Pairs: 2 for each pair of equal ranks.
    let pairs = 0;
    const byRank = {};
    all.forEach((c, i) => (byRank[c.r] = byRank[c.r] || []).push(i));
    let maxSame = 0;
    for (const r in byRank) {
      const n = byRank[r].length;
      maxSame = Math.max(maxSame, n);
      if (n >= 2) {
        const p = n * (n - 1);
        pairs += p;
        steps.push({ kind: n === 2 ? "pair" : n === 3 ? "pairRoyal" : "doublePairRoyal", idx: byRank[r].slice(), pts: p });
      }
    }

    // Runs: longest stretch of consecutive ranks (3+), times the duplicates in it.
    let runs = 0, runLen = 0, runMult = 0;
    const cnt = new Array(15).fill(0);
    all.forEach((c) => cnt[c.r]++);
    for (let start = 1; start <= 11; start++) {
      if (!cnt[start] || cnt[start - 1]) continue;
      let len = 0, mult = 1;
      while (start + len <= 13 && cnt[start + len]) { mult *= cnt[start + len]; len++; }
      if (len >= 3) {
        runLen = len; runMult = mult; runs = len * mult;
        const idx = [];
        all.forEach((c, i) => { if (c.r >= start && c.r < start + len) idx.push(i); });
        steps.push({ kind: "run", idx, pts: runs, len, mult });
      }
    }

    // Flush: the four held cards in one suit, plus one if the cut matches.
    let flush = 0;
    if (held.every((c) => c.s === held[0].s)) {
      flush = cut.s === held[0].s ? 5 : 4;
      steps.push({ kind: "flush", idx: flush === 5 ? [0, 1, 2, 3, 4] : [0, 1, 2, 3], pts: flush });
    }

    // Nobs: a jack in hand of the cut card's suit.
    let nobs = 0;
    held.forEach((c, i) => {
      if (c.r === 11 && c.s === cut.s) { nobs = 1; steps.push({ kind: "nobs", idx: [i, 4], pts: 1 }); }
    });

    const total = fifteens + pairs + runs + flush + nobs;
    let t = 0;
    steps.forEach((s) => { t += s.pts; s.total = t; });
    return { fifteens, pairs, runs, flush, nobs, total, runLen, runMult, maxSame, steps };
  }

  // Say a step the way cribbage players do: "fifteen-two", "and a pair is six".
  const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
    "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty", "twenty-one", "twenty-two",
    "twenty-three", "twenty-four", "twenty-five", "twenty-six", "twenty-seven", "twenty-eight", "twenty-nine"];
  const word = (n) => NUM[n] || String(n);
  const RUN_WORDS = { 3: "three", 4: "four", 5: "five" };
  function say(step, first) {
    const n = word(step.total);
    switch (step.kind) {
      case "fifteen": return "fifteen-" + n;
      case "pair": return (first ? "a pair is " : "and a pair is ") + n;
      case "pairRoyal": return (first ? "pair royal is " : "and pair royal is ") + n;
      case "doublePairRoyal": return (first ? "double pair royal is " : "and double pair royal is ") + n;
      case "run": {
        const kind = step.mult === 1 ? "a run of " : step.mult === 2 ? "a double run of " : step.mult === 3 ? "a triple run of " : "a double-double run of ";
        return (first ? "" : "and ") + kind + RUN_WORDS[step.len] + " is " + n;
      }
      case "flush": return (first ? "a flush is " : "and a flush is ") + n;
      case "nobs": return (first ? "his nobs is " : "and his nobs is ") + n;
    }
    return n;
  }
  function sayCount(c) {
    if (!c.total) return ["Nineteen. Nothing there"];
    return c.steps.map((s, i) => say(s, i === 0 || s.kind === "fifteen"));
  }

  // The scorecard. Upper boxes count one part of the hand; lower boxes pay fixed points when made.
  const BOXES = [
    { id: "fifteens", name: "Fifteens", section: "upper", rule: "2 per fifteen", score: (c) => c.fifteens },
    { id: "pairs", name: "Pairs", section: "upper", rule: "2 per pair", score: (c) => c.pairs },
    { id: "runs", name: "Runs", section: "upper", rule: "1 per card in runs", score: (c) => c.runs },
    { id: "flushNobs", name: "Flush & Nobs", section: "upper", rule: "Flush 4–5, nobs 1", score: (c) => c.flush + c.nobs },
    { id: "fullCount", name: "Full Count", section: "lower", rule: "Any hand, full count", score: (c) => c.total, made: () => true },
    { id: "fifteenSix", name: "Fifteen-Six", section: "lower", rule: "6+ from fifteens", points: 15, made: (c) => c.fifteens >= 6 },
    { id: "doubleRun", name: "Double Run", section: "lower", rule: "A run with a pair in it", points: 20, made: (c) => c.runLen >= 3 && c.runMult >= 2 },
    { id: "twelvePlus", name: "Twelve Plus", section: "lower", rule: "Hand counts 12+", points: 25, made: (c) => c.total >= 12 },
    { id: "fifteenEight", name: "Fifteen-Eight", section: "lower", rule: "8+ from fifteens", points: 25, made: (c) => c.fifteens >= 8 },
    { id: "pairRoyal", name: "Pair Royal", section: "lower", rule: "Three of a kind", points: 30, made: (c) => c.maxSame >= 3 },
    { id: "sixteenPlus", name: "Sixteen Plus", section: "lower", rule: "Hand counts 16+", points: 40, made: (c) => c.total >= 16 },
    { id: "fiveRun", name: "Five-Card Run", section: "lower", rule: "Five in a row", points: 50, made: (c) => c.runLen === 5 },
  ];
  const BOX = Object.fromEntries(BOXES.map((b) => [b.id, b]));
  const UPPER_BONUS_AT = 14, UPPER_BONUS = 30;

  // Points a counted hand would put in a box (0 = scratch). doubled for a made called shot.
  function boxScore(id, c, called) {
    const b = BOX[id];
    if (b.points) {
      if (!b.made(c)) return 0;
      return called ? b.points * 2 : b.points;
    }
    return b.score(c);
  }
  const boxMade = (id, c) => { const b = BOX[id]; return b.made ? b.made(c) : b.score(c) > 0; };

  // sheet: { boxId: number | undefined }
  function totals(sheet) {
    let upper = 0, lower = 0;
    for (const b of BOXES) {
      const v = sheet[b.id];
      if (typeof v !== "number") continue;
      if (b.section === "upper") upper += v; else lower += v;
    }
    const bonus = upper >= UPPER_BONUS_AT ? UPPER_BONUS : 0;
    return { upper, bonus, lower, total: upper + bonus + lower };
  }

  // Chips paid back by final score. Retuned for the two-card cut and Papa Doc's Magic Flip, which push
  // scores up about 50 points: each line sits at the same percentile of simulated games as the original
  // one-cut table (110 / 140 / 170 / 200 / 240), so the chips come back at the same rate. See tools/simulate.js.
  const PAYOUTS = [[290, 750], [250, 300], [220, 150], [190, 100], [160, 50], [0, 0]];
  const payout = (score) => PAYOUTS.find(([min]) => score >= min)[1];

  // Chance of making each box (and average points) if the held cards are kept,
  // the rest are redrawn once (when a draw is left), and then the cut flips.
  // deck is the cards still available this turn.
  // With two cut cards, a box counts as made if either cut makes it, and points are the better of the two.
  function odds(held, deck, drawLeft, samples = 2500, rnd = Math.random, cuts = 2) {
    const need = drawLeft ? 4 - held.length : 0;
    const made = {}, pts = {};
    BOXES.forEach((b) => { made[b.id] = 0; pts[b.id] = 0; });
    const d = deck.slice();
    const n = d.length;
    for (let k = 0; k < samples; k++) {
      // Partial Fisher-Yates for need + 1 cards.
      for (let i = 0; i < need + cuts; i++) {
        const j = i + Math.floor(rnd() * (n - i));
        const t = d[i]; d[i] = d[j]; d[j] = t;
      }
      const hand = held.concat(d.slice(0, need));
      const cs = [];
      for (let k2 = 0; k2 < cuts; k2++) cs.push(count(hand, d[need + k2]));
      for (const b of BOXES) {
        if (cs.some((c) => boxMade(b.id, c))) made[b.id]++;
        pts[b.id] += Math.max(...cs.map((c) => boxScore(b.id, c, false)));
      }
    }
    const out = {};
    BOXES.forEach((b) => (out[b.id] = { chance: made[b.id] / samples, avg: pts[b.id] / samples }));
    return out;
  }

  // Papa Doc's pick: the cut card that puts the most points on the scorecard this turn.
  // open is the list of open box ids; call is a called box or null. Ties go to the bigger count.
  function bestCut(held, deck, open, call) {
    let best = null;
    for (const cut of deck) {
      const c = count(held, cut);
      const v = call ? boxScore(call, c, true) : Math.max(...open.map((id) => boxScore(id, c, false)));
      if (!best || v > best.v || (v === best.v && c.total > best.total)) best = { v, total: c.total, cut };
    }
    return best.cut;
  }

  const api = { bestCut, RANKS, SUITS, SUIT_NAMES, value, newDeck, shuffle, count, sayCount, BOXES, BOX, boxScore, boxMade, totals,
    UPPER_BONUS_AT, UPPER_BONUS, PAYOUTS, payout, odds };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Crib = api;
})(typeof self !== "undefined" ? self : this);

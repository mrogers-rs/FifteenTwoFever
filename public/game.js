// Fifteen-Two Fever: the game.
(() => {
  "use strict";
  const C = window.Crib;
  const $ = (id) => document.getElementById(id);
  const KEY = "ftf:v1";
  const BUY_IN = 100;
  const JACKPOT_BASE = 5000;
  const REFILL = 500;
  const today = () => new Date().toLocaleDateString("en-CA");

  // ---------- Saved state ----------
  function fresh() {
    return {
      bankroll: REFILL,
      jackpot: JACKPOT_BASE,
      refillDay: today(),
      player: { id: (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()), name: "" },
      settings: { sound: true, music: true, voice: false, fourColor: true, odds: false, autoCount: true },
      stats: { played: 0, best: 0, total: 0, hands29: 0, fiveRuns: 0, fevers: 0, shotsCalled: 0, shotsMade: 0, bonuses: 0, chipsWon: 0, bestHand: 0 },
      pending: [], // leaderboard submissions waiting for a connection
      game: null,
    };
  }
  let S;
  try { S = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { S = fresh(); }
  S.settings = Object.assign(fresh().settings, S.settings);
  S.stats = Object.assign(fresh().stats, S.stats);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode */ } };
  Sfx.enabled = S.settings.sound;
  Sfx.music = S.settings.music;

  // Daily refill: each new day the bankroll comes back up to 500.
  let refillNote = "";
  if (S.refillDay !== today()) {
    if (S.bankroll < REFILL) { refillNote = `Good morning! Your bankroll is topped back up to ${REFILL} chips.`; S.bankroll = REFILL; }
    S.refillDay = today();
    save();
  }

  // ---------- Screens ----------
  const screens = ["home", "game", "over", "board", "stats", "rules", "settings"];
  let backTo = "home";
  function show(id) {
    if (id !== "game" && id !== "over" && ["board", "stats", "rules", "settings"].includes(id)) {
      const cur = screens.find((s) => !$(s).hidden);
      if (cur && !["board", "stats", "rules", "settings"].includes(cur)) backTo = cur;
    }
    screens.forEach((s) => ($(s).hidden = s !== id));
    window.scrollTo(0, 0);
    if (id === "home") renderHome();
  }
  document.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => { show(backTo); if (backTo === "game") render(); }));

  const fmt = (n) => n.toLocaleString("en-US");

  // ---------- Cards ----------
  function cardEl(c, opts = {}) {
    const el = document.createElement(opts.button ? "button" : "div");
    if (opts.button) el.type = "button";
    if (!c) { el.className = "card back"; el.setAttribute("aria-label", "Face-down card"); return el; }
    const red = c.s === 1 || c.s === 2;
    el.className = `card suit${c.s}` + (S.settings.fourColor ? " four" : red ? " red" : "");
    const r = C.RANKS[c.r], s = C.SUITS[c.s] + "\uFE0E";
    const face = c.r > 10 ? `<span class="pip face">${r}</span>` : `<span class="pip">${s}</span>`;
    el.innerHTML = `<span class="corner"><span class="rank">${r}</span><span class="cs">${s}</span></span>${face}`;
    el.setAttribute("aria-label", `${r === "A" ? "Ace" : r === "J" ? "Jack" : r === "Q" ? "Queen" : r === "K" ? "King" : r} of ${C.SUIT_NAMES[c.s]}`);
    return el;
  }
  const same = (a, b) => a && b && a.r === b.r && a.s === b.s;

  // ---------- Game flow ----------
  let G = null; // S.game
  let busy = false; // during the count animation
  let selected = null; // box picked, waiting for "Score it"
  let counting = null; // { steps, shown, total, timer }
  let oddsCache = null; // { key, odds }
  let lastHandKeys = [null, null, null, null];

  function newGame() {
    let buyIn = BUY_IN;
    if (S.bankroll < BUY_IN) buyIn = 0; // the house covers him when he's short
    S.bankroll -= buyIn;
    S.jackpot += 5;
    G = S.game = {
      turn: 0, sheet: {}, buyIn, deck: [], hand: [], held: [false, false, false, false], drawsLeft: 2,
      call: null, cut: null, phase: "hold", spoken: [], shots: 0, shotsMade: 0, jackpotWon: 0, hands: [],
    };
    startTurn();
    show("game");
    render();
    Sfx.shuffle();
    G.hand.forEach((_, i) => Sfx.flip(0.5 + i * 0.09));
    if (!buyIn) toast("You're short on chips, so the house is covering this buy-in.");
  }

  function startTurn() {
    G.turn++;
    G.deck = C.shuffle(C.newDeck());
    G.hand = G.deck.splice(0, 4);
    G.held = [false, false, false, false];
    G.drawsLeft = 2;
    G.call = null;
    G.cut = null;
    G.cuts = null;
    G.cutPick = null;
    G.papa = false;
    G.phase = "hold";
    G.count = null;
    selected = null;
    oddsCache = null;
    lastHandKeys = [null, null, null, null];
    save();
  }

  // True when the counted hand would score zero in every open box.
  const noFit = () => G && G.phase === "counted" && openBoxes().every((b) => !C.boxScore(b.id, G.count, false));
  const openBoxes = () => C.BOXES.filter((b) => typeof G.sheet[b.id] !== "number");
  const callable = () => openBoxes().filter((b) => b.section === "lower" && b.id !== "fullCount");

  function toggleHold(i) {
    if (G.phase !== "hold" || busy || G.papa) return;
    G.held[i] = !G.held[i];
    Sfx.hold(G.held[i]);
    save(); render();
  }

  function draw() {
    if (G.phase !== "hold" || G.papa || !G.drawsLeft || G.held.every(Boolean)) return;
    G.drawsLeft--;
    let n = 0;
    G.hand = G.hand.map((c, i) => (G.held[i] ? c : (Sfx.flip(0.06 * n++), G.deck.shift())));
    oddsCache = null;
    save(); render();
  }

  const PAPA_CHANCE = 1 / 20;

  // Flip the cut: two cards to choose from, or now and then Papa Doc's Magic Flip.
  function cut() {
    if (G.phase !== "hold" || G.papa) return;
    if (Math.random() < PAPA_CHANCE) {
      const best = C.bestCut(G.hand, G.deck, openBoxes().map((b) => b.id), G.call);
      G.deck = G.deck.filter((c) => !same(c, best));
      G.papa = true;
      G.cuts = [best];
      save();
      papaSplash(best);
      setTimeout(() => chooseCut(0), 2600);
      return;
    }
    G.cuts = G.deck.splice(0, 2);
    G.phase = "choose";
    save();
    Sfx.clunk();
    render();
  }

  function chooseCut(i) {
    if (!G || !G.cuts || !G.cuts[i] || G.cut) return;
    G.cut = G.cuts[i];
    G.cutPick = i;
    G.phase = "counted";
    G.count = C.count(G.hand, G.cut);
    const c = G.count;
    if (c.total === 29) { G.jackpotWon = S.jackpot; S.bankroll += S.jackpot; S.stats.hands29++; S.jackpot = JACKPOT_BASE; }
    if (c.runLen === 5) S.stats.fiveRuns++;
    if (c.total >= 24) S.stats.fevers++;
    S.stats.bestHand = Math.max(S.stats.bestHand, c.total);
    if (G.papa) S.stats.papa = (S.stats.papa || 0) + 1;
    G.hands.push(c.total);
    save();
    if (!G.papa) Sfx.flip();
    $("splash").hidden = true;
    playCount();
  }

  // Walk the count one step at a time, highlighting the cards, the way it's said at the table.
  function playCount() {
    const c = G.count;
    const lines = C.sayCount(c);
    busy = true;
    counting = { lines, shown: 0, steps: c.steps };
    render();
    if (S.settings.voice && "speechSynthesis" in window) {
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(lines.join(", ") + (c.total ? "." : ""));
        u.rate = 0.95;
        speechSynthesis.speak(u);
      } catch (e) { /* no voice */ }
    }
    const step = () => {
      if (!counting) return;
      if (counting.shown >= lines.length) { finishCount(); return; }
      counting.shown++;
      Sfx.count(counting.shown);
      renderTalk(); renderHighlights();
      counting.timer = setTimeout(step, S.settings.autoCount ? 750 : 750);
    };
    counting.timer = setTimeout(step, 550);
  }

  function skipCount() {
    if (!counting) return;
    clearTimeout(counting.timer);
    counting.shown = counting.lines.length;
    finishCount();
  }

  function finishCount() {
    clearTimeout(counting && counting.timer);
    busy = false;
    const c = G.count;
    renderTalk(); renderHighlights();
    if (c.total === 29) splash("29!", `Jackpot! +${fmt(G.jackpotWon)} chips`, "jackpot");
    else if (c.total >= 24) { splash("Fever!", `A ${c.total}-point hand`, "fever"); }
    if (!G.call) setTimeout(() => { if ($("sheet").getBoundingClientRect().bottom > innerHeight + 4) $("sheet").scrollIntoView({ behavior: "smooth", block: "end" }); }, 350);
    if (G.call) {
      // A called shot goes straight into its box: double if made, scratched if not.
      const made = C.boxMade(G.call, c);
      setTimeout(() => {
        if (made) { Sfx.chime(); if (c.total < 24) splash("Shot made!", `${C.BOX[G.call].name} pays ${C.BOX[G.call].points * 2}`, "made"); }
        else { Sfx.miss(); if (c.total < 24) splash("Missed", `${C.BOX[G.call].name} is scratched`, "missed"); }
        place(G.call);
      }, c.total >= 24 ? 1400 : 250);
    }
    render();
  }

  function place(id) {
    if (G.phase !== "counted" || typeof G.sheet[id] === "number") return;
    const v = C.boxScore(id, G.count, G.call === id);
    G.sheet[id] = v;
    if (G.call) { S.stats.shotsCalled++; G.shots++; if (v > 0) { S.stats.shotsMade++; G.shotsMade++; } }
    G.phase = "placed";
    G.lastPlaced = id;
    if (!G.call) { if (v > 0) Sfx.place(); else Sfx.cross(); }
    selected = null;
    counting = null;
    save();
    render();
    flashBox(id);
    // Deal the next hand on its own once the box has flashed (longer after a called shot's splash).
    const turn = G.turn;
    setTimeout(() => { if (G && G.phase === "placed" && G.turn === turn && $("modal").hidden) next(); }, G.call ? 1700 : G.turn >= 12 ? 1400 : 900);
  }

  function next() {
    if (G.phase !== "placed") return;
    if (G.turn >= 12) { endGame(); return; }
    startTurn();
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
    Sfx.shuffle();
    G.hand.forEach((_, i) => Sfx.flip(0.5 + i * 0.09));
  }

  function endGame() {
    const t = C.totals(G.sheet);
    const paid = C.payout(t.total);
    S.bankroll += paid;
    const st = S.stats;
    st.played++; st.total += t.total; st.best = Math.max(st.best, t.total); st.chipsWon += paid;
    if (t.bonus) st.bonuses++;
    const result = { score: t.total, totals: t, paid, buyIn: G.buyIn, sheet: Object.assign({}, G.sheet), jackpotWon: G.jackpotWon, newBest: t.total >= st.best && st.played > 0 };
    S.lastResult = result;
    S.game = G = null;
    S.pending.push({ player: S.player.id, score: t.total, sheet: result.sheet, at: Date.now() });
    save();
    renderOver(result);
    show("over");
    if (paid >= 300) Sfx.coins(16); else if (paid) Sfx.coins(6);
    submitPending();
  }

  // ---------- Rendering: game ----------
  function render() {
    if (!G) return;
    const t = C.totals(G.sheet);
    $("turn").textContent = `${G.turn}/12`;
    $("score").textContent = t.total;
    $("chips").textContent = fmt(S.bankroll);
    renderCut();
    renderHand();
    renderTalk();
    renderShot();
    renderActions();
    renderSheet();
    renderHighlights();
    if (S.settings.odds && G.phase === "hold") requestOdds();
  }

  function renderCut() {
    const slot = $("cut");
    $("cut-label").textContent = G.papa ? "Papa Doc's pick" : G.phase === "choose" ? "Pick one" : "Cut";
    const key = `${G.turn}|${G.phase}|${G.cutPick}|${(G.cuts || []).map((c) => c.r + "-" + c.s).join(",")}|${S.settings.fourColor}`;
    if (slot.dataset.key === key) return;
    const wasChoose = slot.dataset.phase === "choose";
    slot.dataset.key = key;
    slot.dataset.phase = G.phase;
    slot.classList.toggle("papa", !!G.papa);
    if (G.papa && G.cuts) {
      const card = cardEl(G.cuts[0]);
      card.classList.add("flip-in");
      const wrap = document.createElement("div"); wrap.className = "card-slot chosen"; wrap.append(card);
      const doc = document.createElement("div"); doc.className = "papa-mini";
      doc.innerHTML = `<img src="papa-doc.webp" alt="Papa Doc">`;
      slot.replaceChildren(wrap, doc);
      return;
    }
    if (!G.cuts) {
      slot.replaceChildren(...[0, 1].map(() => { const w = document.createElement("div"); w.className = "card-slot"; w.append(cardEl(null)); return w; }));
      return;
    }
    slot.replaceChildren(...G.cuts.map((c, i) => {
      const w = document.createElement("div");
      w.className = "card-slot";
      const el = cardEl(c, { button: G.phase === "choose" });
      if (G.phase === "choose" || !wasChoose) { el.classList.add("flip-in"); el.style.animationDelay = `${i * 120}ms`; }
      w.append(el);
      if (G.phase === "choose") {
        const cc = C.count(G.hand, c);
        const tag = document.createElement("span");
        tag.className = "cut-tag" + (G.call && C.boxMade(G.call, cc) ? " makes" : "");
        tag.textContent = G.call ? (C.boxMade(G.call, cc) ? "Makes it!" : `Counts ${cc.total}`) : `Counts ${cc.total}`;
        w.append(tag);
        el.addEventListener("click", () => { Sfx.unlock(); chooseCut(i); });
        el.setAttribute("aria-label", el.getAttribute("aria-label") + `, hand would count ${cc.total}`);
      } else {
        w.classList.add(i === G.cutPick ? "chosen" : "unchosen");
      }
      return w;
    }));
  }

  function renderHand() {
    const hand = $("hand");
    if (hand.children.length !== 4) {
      hand.replaceChildren(...[0, 1, 2, 3].map((i) => {
        const wrap = document.createElement("div");
        wrap.className = "slot";
        wrap.addEventListener("click", () => toggleHold(i));
        return wrap;
      }));
    }
    G.hand.forEach((c, i) => {
      const wrap = hand.children[i];
      const key = `${c.r}-${c.s}-${G.turn}`;
      if (lastHandKeys[i] !== key || !wrap.firstChild) {
        const el = cardEl(c, { button: true });
        el.classList.add("flip-in");
        el.style.animationDelay = `${i * 60}ms`;
        wrap.replaceChildren(el, Object.assign(document.createElement("span"), { className: "held-tag", textContent: "HELD" }));
        lastHandKeys[i] = key;
      }
      const held = G.phase === "hold" && G.held[i];
      wrap.classList.toggle("held", held);
      wrap.classList.toggle("locked", G.phase !== "hold");
      wrap.firstChild.setAttribute("aria-pressed", String(held));
    });
  }

  function renderHighlights() {
    const lit = new Set();
    if (busy && counting && counting.shown > 0 && counting.shown <= counting.steps.length) {
      counting.steps[counting.shown - 1].idx.forEach((i) => lit.add(i));
    }
    [...$("hand").children].forEach((w, i) => w.classList.toggle("lit", lit.has(i)));
    [...$("cut").querySelectorAll(".card-slot")].forEach((w) => w.classList.toggle("lit", lit.has(4) && w.classList.contains("chosen")));
  }

  function renderTalk() {
    const talk = $("talk");
    if (G.phase === "hold" && !G.papa) {
      const msg = G.drawsLeft === 2
        ? (G.held.some(Boolean) ? "Hold what you like, then <b>Draw</b>." : "Tap cards to <b>hold</b> them. Draw replaces the rest.")
        : G.drawsLeft === 1 ? "One more draw, or flip the cut." : "No draws left. Flip the cut!";
      talk.innerHTML = `<p class="hint">${msg}</p>`;
      return;
    }
    if (G.phase === "choose") {
      talk.innerHTML = `<p class="hint"><b>Two cut cards!</b> Tap the one you want as your fifth card.</p>`;
      return;
    }
    if (!G.count) { talk.innerHTML = G.papa ? `<p class="hint"><b>Papa Doc</b> is picking your card…</p>` : ""; return; }
    const c = G.count;
    const lines = counting ? counting.lines.slice(0, counting.shown) : C.sayCount(c);
    const done = !counting || counting.shown >= counting.lines.length;
    talk.innerHTML = `<p class="say">${lines.map((l, i) => `<span>${i === 0 ? l[0].toUpperCase() + l.slice(1) : l}</span>`).join(", ")}${done && lines.length ? "." : "…"}</p>` +
      (done ? `<p class="total"><span>Hand counts</span> <b class="roll" data-to="${c.total}">${c.total}</b></p>` : "");
    if (done) rollNumber(talk.querySelector(".roll"));
  }

  function rollNumber(el) {
    if (!el || el.dataset.rolled) return;
    el.dataset.rolled = "1";
    const to = Number(el.dataset.to);
    if (!to) return;
    let n = 0;
    const steps = Math.min(to, 12);
    const iv = setInterval(() => {
      n++;
      el.textContent = Math.round((to * n) / steps);
      if (n >= steps) clearInterval(iv);
    }, 40);
  }

  function renderShot() {
    const b = $("shot-banner");
    if (!G.call) { b.hidden = true; return; }
    const box = C.BOX[G.call];
    b.hidden = false;
    b.innerHTML = `<span class="shot-label">Shot called</span> <b>${box.name}</b> <span>pays ${box.points * 2}</span>`;
  }

  function button(label, cls, fn, opts = {}) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "btn " + cls;
    el.innerHTML = label;
    if (opts.disabled) el.disabled = true;
    el.addEventListener("click", () => { Sfx.unlock(); fn(); });
    return el;
  }

  function renderActions() {
    const a = $("actions");
    const out = [];
    if (G.phase === "hold" && !G.papa) {
      // Same three buttons in the same places all turn, so Draw never moves under his thumb.
      const canCall = G.drawsLeft === 2 && callable().length > 0;
      out.push(button(canCall ? (G.call ? "Change shot" : "Call your shot") : G.call ? "Shot is locked in" : "No shot this hand",
        "gold wide", openCallSheet, { disabled: !canCall }));
      const allHeld = G.held.every(Boolean);
      out.push(button(G.drawsLeft ? `Draw <small>${G.drawsLeft} left</small>` : "Draw <small>none left</small>", "primary", draw,
        { disabled: allHeld || !G.drawsLeft }));
      out.push(button("Flip the cut", G.drawsLeft === 0 || allHeld ? "primary" : "", cut));
    } else if (G.phase === "choose" || (G.phase === "hold" && G.papa)) {
      const p = document.createElement("p");
      p.className = "pick";
      p.textContent = G.papa ? "Papa Doc's Magic Flip!" : "Tap a cut card.";
      out.push(p);
    } else if (G.phase === "counted") {
      if (busy) out.push(button("Skip count", "", skipCount));
      else if (G.call) out.push(button("…", "", () => {}, { disabled: true }));
      else if (selected) {
        const v = C.boxScore(selected, G.count, false);
        out.push(button(v ? `Score ${v} in ${C.BOX[selected].name}` : `✕ Cross off ${C.BOX[selected].name}`, v ? "primary wide" : "danger wide", () => place(selected)));
      } else {
        const p = document.createElement("p");
        p.className = "pick";
        p.textContent = noFit() ? "Nothing fits. Tap a box to cross it off." : "Pick a box on the scorecard.";
        out.push(p);
      }
    } else if (G.phase === "placed") {
      out.push(button(G.turn >= 12 ? "Cash out" : "Next hand", "primary wide", next));
    }
    a.replaceChildren(...out);
  }

  function renderSheet() {
    const showOdds = S.settings.odds && G.phase === "hold";
    $("btn-odds").setAttribute("aria-pressed", String(S.settings.odds));
    $("btn-odds").textContent = S.settings.odds ? "Hide odds" : "Show odds";
    const odds = showOdds && oddsCache && oddsCache.key === oddsKey() ? oddsCache.odds : null;
    const t = C.totals(G.sheet);
    const mk = (b) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "box";
      el.dataset.id = b.id;
      const filled = typeof G.sheet[b.id] === "number";
      let val = "", sub = b.points ? `${b.points}` : "";
      if (filled) {
        val = String(G.sheet[b.id]);
        el.classList.add("filled");
        if (G.sheet[b.id] === 0) el.classList.add("scratched");
      } else if (G.phase === "counted" && !busy) {
        const v = C.boxScore(b.id, G.count, false);
        val = v ? String(v) : "✕";
        el.classList.add(v ? "can" : "zero");
        if (selected === b.id) el.classList.add("selected");
      } else if (odds) {
        const o = odds[b.id];
        val = b.points ? `${Math.round(o.chance * 100)}%` : `~${o.avg.toFixed(1)}`;
        el.classList.add("odds");
        if (b.points) el.style.setProperty("--p", o.chance);
      }
      if (G.call === b.id) el.classList.add("called");
      el.innerHTML = `<span class="bname">${b.name}${b.points ? `<i>${b.points}</i>` : ""}</span><span class="brule">${b.rule}</span><span class="bval">${val}</span>`;
      el.setAttribute("aria-label", `${b.name}: ${b.rule}. ${filled ? "Scored " + G.sheet[b.id] : val === "✕" ? "Tap to cross off" : val ? "Would score " + val : "Open"}`);
      el.addEventListener("click", () => pickBox(b.id));
      return el;
    };
    const upper = C.BOXES.filter((b) => b.section === "upper").map(mk);
    const bonus = document.createElement("div");
    bonus.className = "bonus" + (t.bonus ? " got" : "");
    bonus.innerHTML = `<span>Upper ${t.upper}/${C.UPPER_BONUS_AT}</span><b>${t.bonus ? "+30 bonus!" : "Bonus +30"}</b>`;
    const sum = document.createElement("div");
    sum.className = "sum";
    sum.innerHTML = `<span>Upper</span><b>${t.upper + t.bonus}</b><span>Lower</span><b>${t.lower}</b><span>Total</span><b>${t.total}</b>`;
    $("sheet").classList.toggle("no-fit", noFit() && !busy);
    $("upper").replaceChildren(...upper, bonus, sum);
    $("lower").replaceChildren(...C.BOXES.filter((b) => b.section === "lower").map(mk));
  }

  function pickBox(id) {
    if (!G || G.phase !== "counted" || busy || G.call || typeof G.sheet[id] === "number") return;
    Sfx.tick();
    if (selected === id) { place(id); return; } // second tap scores it
    selected = id;
    renderSheet(); renderActions();
  }

  function flashBox(id) {
    const el = document.querySelector(`.box[data-id="${id}"]`);
    if (el) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
  }

  // ---------- Call your shot ----------
  function openCallSheet() {
    const list = document.createElement("div");
    list.className = "call-list";
    const odds = oddsCache && oddsCache.key === oddsKey() ? oddsCache.odds : null;
    callable().forEach((b) => {
      const el = button(`<span>${b.name}</span><small>${b.rule}</small><b>${b.points * 2}</b>${odds ? `<em>${Math.round(odds[b.id].chance * 100)}% with these holds</em>` : ""}`,
        "call-opt" + (G.call === b.id ? " on" : ""), () => { G.call = b.id; save(); closeModal(); render(); Sfx.clunk(); });
      list.appendChild(el);
    });
    const foot = document.createElement("div");
    foot.className = "modal-foot";
    if (G.call) foot.appendChild(button("Take back the call", "", () => { G.call = null; save(); closeModal(); render(); }));
    foot.appendChild(button("Never mind", "", closeModal));
    modal("Call your shot", [
      Object.assign(document.createElement("p"), { className: "modal-note", textContent: "Make it and it scores double. Miss and it's scratched. You can change your mind until you draw." }),
      list, foot,
    ]);
    if (!odds) requestOdds(() => { if (!$("modal").hidden) openCallSheet(); });
  }

  // ---------- Odds (computed in a worker so the screen never stalls) ----------
  let worker = null, oddsWaiting = [];
  const oddsKey = () => G ? `${G.turn}|${G.drawsLeft}|${G.hand.map((c, i) => (G.held[i] ? `${c.r}${c.s}` : "_")).join(",")}` : "";
  function requestOdds(cb) {
    if (!G || G.phase !== "hold") return;
    const key = oddsKey();
    if (oddsCache && oddsCache.key === key) { cb && cb(); return; }
    if (cb) oddsWaiting.push(cb);
    if (requestOdds.pending === key) return;
    requestOdds.pending = key;
    const held = G.hand.filter((_, i) => G.held[i]);
    // Cards he's let go this turn don't come back; the unheld ones still in hand get replaced too.
    const deck = G.deck.slice();
    const msg = { key, held, deck, drawLeft: G.drawsLeft > 0 && held.length < 4 };
    try {
      if (!worker) {
        worker = new Worker("odds-worker.js");
        worker.onmessage = (e) => {
          requestOdds.pending = null;
          if (!G || e.data.key !== oddsKey()) return;
          oddsCache = { key: e.data.key, odds: e.data.odds };
          renderSheet();
          const w = oddsWaiting; oddsWaiting = []; w.forEach((f) => f());
        };
      }
      worker.postMessage(msg);
    } catch (e) {
      setTimeout(() => {
        requestOdds.pending = null;
        oddsCache = { key, odds: C.odds(held, deck, msg.drawLeft, 1500) };
        renderSheet();
        const w = oddsWaiting; oddsWaiting = []; w.forEach((f) => f());
      }, 0);
    }
  }
  $("btn-odds").addEventListener("click", () => {
    S.settings.odds = !S.settings.odds; save(); render();
  });

  // ---------- Modal, splash, toast ----------
  function modal(title, body) {
    $("modal-title").textContent = title;
    $("modal-body").replaceChildren(...body);
    $("modal").hidden = false;
  }
  function closeModal() { $("modal").hidden = true; }
  $("modal").addEventListener("click", (e) => { if (e.target === $("modal")) closeModal(); });

  function papaSplash(card) {
    const s = $("splash");
    s.className = "splash papa";
    $("splash-text").innerHTML = `<img class="papa-photo" src="papa-doc.webp" alt=""><span>Papa Doc's<br>Magic Flip!</span>`;
    $("splash-sub").textContent = `He picked the ${cardName(card)} for you.`;
    s.hidden = false;
    Sfx.fever();
    clearTimeout(splashTimer);
    splashTimer = setTimeout(() => (s.hidden = true), 2500);
    render();
  }
  const cardName = (c) => `${({ 1: "ace", 11: "jack", 12: "queen", 13: "king" })[c.r] || c.r} of ${C.SUIT_NAMES[c.s]}`;

  let splashTimer = 0;
  function splash(text, sub, kind) {
    const s = $("splash");
    $("splash-text").textContent = text;
    $("splash-text").className = "splash-text";
    $("splash-sub").textContent = sub || "";
    s.className = "splash " + kind;
    s.hidden = false;
    if (kind === "fever" || kind === "jackpot") Sfx.fever();
    clearTimeout(splashTimer);
    splashTimer = setTimeout(() => (s.hidden = true), kind === "fever" || kind === "jackpot" ? 2200 : 1300);
  }
  $("splash").addEventListener("click", () => ($("splash").hidden = true));

  function toast(text) {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 4200);
  }

  // ---------- Home ----------
  function renderHome() {
    $("home-bank").textContent = fmt(S.bankroll);
    $("home-jackpot").textContent = fmt(S.jackpot);
    const note = $("home-note");
    note.hidden = !refillNote;
    note.textContent = refillNote;
    const btn = $("btn-play");
    if (S.game) btn.innerHTML = `Resume game <small>Turn ${S.game.turn} of 12</small>`;
    else btn.innerHTML = S.bankroll >= BUY_IN ? `Deal me in <small>${BUY_IN} chips</small>` : "Deal me in <small>The house is buying</small>";
  }
  $("btn-play").addEventListener("click", () => {
    Sfx.unlock();
    refillNote = "";
    if (S.game) {
      G = S.game;
      if (G.phase === "counted") { busy = false; counting = null; if (G.call) { place(G.call); } }
      if (G.phase === "hold" && G.papa && G.cuts) setTimeout(() => chooseCut(0), 300);
      lastHandKeys = [null, null, null, null];
      show("game"); render();
    } else newGame();
  });
  $("btn-board").addEventListener("click", () => openBoard());
  $("btn-stats").addEventListener("click", () => { renderStats(); show("stats"); });
  $("btn-rules").addEventListener("click", () => show("rules"));
  $("btn-settings").addEventListener("click", () => { renderSettings(); show("settings"); });
  $("btn-menu").addEventListener("click", () => {
    const body = [
      button("Keep playing", "primary", closeModal),
      button("How to play", "", () => { closeModal(); show("rules"); }),
      button("Settings", "", () => { closeModal(); renderSettings(); show("settings"); }),
      button("Leaderboard", "", () => { closeModal(); openBoard(); }),
      button("Home (game is saved)", "", () => { closeModal(); show("home"); }),
      button("Quit game", "danger", confirmQuit),
    ];
    const wrap = document.createElement("div"); wrap.className = "stack"; wrap.append(...body);
    modal("Paused", [wrap]);
  });

  function confirmQuit() {
    const wrap = document.createElement("div"); wrap.className = "stack";
    wrap.append(
      Object.assign(document.createElement("p"), { className: "modal-note", textContent: G && G.buyIn ? `This game ends now with no payout. The ${BUY_IN}-chip buy-in isn't refunded, and the score doesn't go on the leaderboard.` : "This game ends now and the score doesn't go on the leaderboard." }),
      button("Yes, quit this game", "danger", quitGame),
      button("Keep playing", "primary", closeModal),
    );
    modal("Quit this game?", [wrap]);
  }
  function quitGame() {
    if (counting) clearTimeout(counting.timer);
    counting = null; busy = false; selected = null;
    S.game = G = null;
    save();
    closeModal();
    Sfx.miss();
    show("home");
    syncChips();
  }

  // ---------- Cash-out ----------
  function renderOver(r) {
    $("final-score").textContent = r.score;
    $("breakdown").innerHTML = `<span>Upper ${r.totals.upper}</span><span>Bonus ${r.totals.bonus}</span><span>Lower ${r.totals.lower}</span>`;
    $("payout-table").innerHTML = C.PAYOUTS.slice().reverse().map(([min], i, arr) => {
      const max = i < arr.length - 1 ? arr[i + 1][0] - 1 : null;
      const pays = C.payout(min);
      const hit = r.score >= min && (max === null || r.score <= max);
      const label = min === 0 ? `Under ${arr[1][0]}` : max === null ? `${min}+` : `${min}–${max}`;
      return `<div class="prow${hit ? " hit" : ""}"><span>${label}</span><b>${pays ? fmt(pays) : "0"}</b></div>`;
    }).join("");
    const net = r.paid - r.buyIn;
    $("paid").innerHTML = `<b>${r.paid ? `+${fmt(r.paid)} chips` : "No payout this time"}</b><small>${net >= 0 ? "Up" : "Down"} ${fmt(Math.abs(net))} on the game · Bankroll ${fmt(S.bankroll)}</small>` +
      (r.jackpotWon ? `<small class="jp">Plus the 29 jackpot: ${fmt(r.jackpotWon)} chips!</small>` : "");
    renderSubmit();
  }

  function renderSubmit(status) {
    const el = $("submit");
    if (!S.player.name) {
      el.innerHTML = `<p>Put your score on the global leaderboard. What name should it show?</p>`;
      const form = document.createElement("form");
      form.className = "name-form";
      form.innerHTML = `<input id="name-input" maxlength="16" autocomplete="nickname" placeholder="Your name" aria-label="Your name"><button class="btn primary" type="submit">Post it</button>`;
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const v = $("name-input").value.trim();
        if (!v) return;
        S.player.name = v.slice(0, 16); save();
        renderSubmit("Posting…");
        submitPending();
      });
      el.appendChild(form);
      return;
    }
    el.innerHTML = `<p class="note">${status || ""}</p>`;
  }

  async function submitPending() {
    if (!S.player.name || !S.pending.length) return;
    const queue = S.pending.slice();
    for (const p of queue) {
      try {
        const res = await fetch("/api/scores", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ player: S.player.id, name: S.player.name, score: p.score, sheet: p.sheet, chips: S.bankroll }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok || res.status === 400) {
          S.pending = S.pending.filter((x) => x !== p && x.at !== p.at);
          save();
          if (res.ok) lastSynced = S.bankroll;
          if (res.ok && !$("over").hidden && S.lastResult && p.score === S.lastResult.score) {
            renderSubmit(`On the leaderboard as <b>${esc(S.player.name)}</b>: this game ranks <b>#${data.rank.week}</b> this week and <b>#${data.rank.all}</b> all time.`);
          }
        } else if (res.status === 429) {
          setTimeout(submitPending, 21000); return;
        } else throw new Error(res.status);
      } catch (e) {
        if (!$("over").hidden) renderSubmit("Couldn't reach the leaderboard. Your score will go up next time you're online.");
        return;
      }
    }
  }
  // Keep the Chip count board up to date with this device's bankroll.
  let lastSynced = null;
  async function syncChips() {
    if (!S.player.name || lastSynced === S.bankroll) return;
    const chips = S.bankroll;
    try {
      const res = await fetch("/api/scores", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ player: S.player.id, name: S.player.name, chips }) });
      if (res.ok) lastSynced = chips;
    } catch (e) { /* offline: try again later */ }
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  window.addEventListener("online", () => { submitPending(); syncChips(); });

  $("btn-again").addEventListener("click", () => { Sfx.unlock(); newGame(); });
  $("btn-over-home").addEventListener("click", () => show("home"));
  $("btn-over-board").addEventListener("click", () => openBoard());

  // ---------- Leaderboard ----------
  let period = "all", kind = "scores";
  const selectTab = (sel, b) => document.querySelectorAll(sel).forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  document.querySelectorAll(".tabs [data-kind]").forEach((b) => b.addEventListener("click", () => {
    kind = b.dataset.kind; selectTab(".tabs [data-kind]", b);
    $("period-tabs").hidden = kind !== "scores";
    loadBoard();
  }));
  document.querySelectorAll(".tabs [data-period]").forEach((b) => b.addEventListener("click", () => {
    period = b.dataset.period; selectTab(".tabs [data-period]", b);
    loadBoard();
  }));
  async function openBoard() { show("board"); await syncChips(); loadBoard(); submitPending(); }
  let boardReq = 0;
  async function loadBoard() {
    const req = ++boardReq;
    const list = $("board-list");
    list.innerHTML = `<p class="note">Loading…</p>`;
    $("board-you").textContent = "";
    const chips = kind === "chips";
    try {
      const res = await fetch(`/api/scores?period=${chips ? "chips" : period}&player=${encodeURIComponent(S.player.id)}`);
      if (!res.ok) throw new Error(res.status);
      const d = await res.json();
      if (req !== boardReq) return;
      if (!d.top.length) {
        list.innerHTML = `<p class="note">${chips ? "No chip counts yet." : `No scores yet${period === "week" ? " this week" : ""}.`} Be the first!</p>`;
      } else {
        const myName = S.player.name;
        list.innerHTML = `<ol class="lb">${d.top.map((r, i) => {
          const v = chips ? r.chips : r.score;
          const me = d.you && r.name === myName && v === (chips ? d.you.chips : d.you.best);
          return `<li class="${me ? "me" : ""}"><span class="rk">${i + 1}</span><span class="nm">${esc(r.name)}</span><b>${chips ? `<span class="mini-chip" aria-hidden="true"></span>${fmt(v)}` : v}</b></li>`;
        }).join("")}</ol>`;
      }
      const you = $("board-you");
      if (chips) {
        you.innerHTML = d.you ? `Your chips: <b>${fmt(d.you.chips)}</b>, #${d.you.rank} of ${d.players} players.`
          : S.player.name ? "Your chip count goes up after your next game." : "Finish a game and pick a name to get on the board.";
      } else {
        you.innerHTML = d.you
          ? `Your best${period === "week" ? " this week" : ""}: <b>${d.you.best}</b>, #${d.you.rank} of ${d.players} players.`
          : `${d.players} player${d.players === 1 ? "" : "s"} so far. Finish a game to get on the board.`;
      }
    } catch (e) {
      if (req === boardReq) list.innerHTML = `<p class="note">Can't reach the leaderboard right now. Check your connection and try again.</p>`;
    }
  }
  $("btn-name").addEventListener("click", () => {
    const form = document.createElement("form");
    form.className = "name-form";
    form.innerHTML = `<input id="rename-input" maxlength="16" placeholder="Your name" aria-label="Your name">`;
    form.querySelector("input").value = S.player.name;
    const ok = button("Save", "primary", () => form.requestSubmit());
    form.appendChild(ok);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = $("rename-input").value.trim().slice(0, 16);
      if (!v) return;
      S.player.name = v; save(); closeModal();
      try { await fetch("/api/scores", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ player: S.player.id, name: v, chips: S.bankroll }) }); lastSynced = S.bankroll; } catch (err) { /* offline */ }
      submitPending();
      loadBoard();
    });
    modal("Your leaderboard name", [form]);
    setTimeout(() => $("rename-input").focus(), 50);
  });

  // ---------- Stats ----------
  function renderStats() {
    const s = S.stats;
    const rows = [
      ["Games played", fmt(s.played)],
      ["Best score", s.best || "—"],
      ["Average score", s.played ? Math.round(s.total / s.played) : "—"],
      ["Chip bankroll", fmt(S.bankroll)],
      ["Best hand", s.bestHand || "—"],
      ["29 hands", s.hands29],
      ["Five-Card Runs", s.fiveRuns],
      ["Fever hands (24+)", s.fevers],
      ["Upper bonuses", s.bonuses],
      ["Papa Doc flips", s.papa || 0],
      ["Shots made", s.shotsCalled ? `${s.shotsMade} of ${s.shotsCalled}` : "—"],
    ];
    $("stats-grid").innerHTML = rows.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("");
  }

  // ---------- Settings ----------
  function renderSettings() {
    const items = [
      ["sound", "Sound", "Card flips, the slot clunk and the disco chime. Turns all sound on or off."],
      ["music", "Lounge music", "A laid-back 70s groove while you play."],
      ["voice", "Read the count aloud", "Says “fifteen-two, fifteen-four…” after each cut."],
      ["fourColor", "Four-color deck", "Spades black, hearts red, diamonds blue, clubs green."],
      ["odds", "Show odds on the scorecard", "The chance of making each box with the cards you're holding."],
    ];
    $("settings-list").replaceChildren(...items.map(([k, label, help]) => {
      const row = document.createElement("label");
      row.className = "setting";
      row.innerHTML = `<span><b>${label}</b><small>${help}</small></span><input type="checkbox" role="switch">`;
      const cb = row.querySelector("input");
      cb.checked = !!S.settings[k];
      cb.addEventListener("change", () => {
        S.settings[k] = cb.checked; save();
        if (k === "sound") { Sfx.enabled = cb.checked; if (cb.checked) { Sfx.start(); Sfx.chime(); } syncMute(); }
        if (k === "music") { Sfx.music = cb.checked; if (cb.checked) Sfx.start(); }
        if (k === "voice" && cb.checked && "speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance("Fifteen-two, fifteen-four, and a pair is six."));
        if (k === "fourColor") lastHandKeys = [null, null, null, null], $("cut").dataset.key = "";
      });
      return row;
    }));
  }

  // ---------- Sound: start screen and mute ----------
  function syncMute() {
    const b = $("btn-mute");
    b.textContent = S.settings.sound ? "🔊" : "🔇";
    b.setAttribute("aria-label", S.settings.sound ? "Sound on. Tap to mute" : "Muted. Tap for sound");
    b.setAttribute("aria-pressed", String(!S.settings.sound));
  }
  $("btn-mute").addEventListener("click", () => {
    S.settings.sound = !S.settings.sound; save();
    Sfx.enabled = S.settings.sound;
    if (S.settings.sound) { Sfx.start(); Sfx.click(); }
    syncMute();
  });
  syncMute();
  $("btn-sound-on").addEventListener("click", () => {
    S.settings.sound = true; save();
    Sfx.enabled = true; Sfx.start(); Sfx.jingle();
    syncMute();
    $("start").hidden = true;
  });
  $("btn-sound-off").addEventListener("click", () => {
    S.settings.sound = false; save();
    Sfx.enabled = false; syncMute();
    $("start").hidden = true;
  });
  // Any later tap also wakes audio up again (iPhone suspends it in the background).
  document.addEventListener("pointerdown", () => { if (S.settings.sound && $("start").hidden) Sfx.unlock(); }, { passive: true });

  // ---------- Start ----------
  document.addEventListener("keydown", (e) => {
    if ($("game").hidden || !G || !$("modal").hidden) return;
    if (e.key >= "1" && e.key <= "4") toggleHold(Number(e.key) - 1);
    else if (e.key === "d" || e.key === "D") draw();
    else if (e.key === "c" || e.key === "C") cut();
    else if (G.phase === "choose" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) chooseCut(e.key === "ArrowLeft" ? 0 : 1);
    else if (e.key === "Enter" && G.phase === "placed") next();
    else if (e.key === " " && busy) { e.preventDefault(); skipCount(); }
  });
  $("talk").addEventListener("click", () => { if (busy) skipCount(); });

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  show("home");
  submitPending();
  syncChips();

  // For testing in the console: FTF.state
  window.FTF = { get state() { return S; } };
})();

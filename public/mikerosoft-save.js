// MikeroSoft save relay. Inside the MikeroSoft Games home-screen app (a frame), iPhones forget a game's
// storage between launches, so this mirrors the game's localStorage to the launcher and restores it
// when the launcher's copy is newer. Load first in <head>: <script src="mikerosoft-save.js" data-game="<id>"></script>
(function () {
  "use strict";
  const LAUNCHER = "https://mikerosoftgames.pages.dev";
  const script = document.currentScript;
  const game = script && script.dataset.game;
  if (!game || window.parent === window) return;
  const STAMP = "mikerosoft:savedAt";
  const RELOADED = "mikerosoft:restored";
  let ls;
  try { ls = window.localStorage; ls.getItem(STAMP); } catch (e) { return; }

  const snapshot = () => {
    const s = {};
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k !== RELOADED) s[k] = ls.getItem(k);
    }
    return s;
  };
  const post = (msg) => { try { window.parent.postMessage(msg, LAUNCHER); } catch (e) { /* not in the launcher */ } };

  let timer = 0, writing = false;
  function push() {
    timer = 0;
    writing = true;
    try { ls.setItem(STAMP, String(Date.now())); } finally { writing = false; }
    post({ type: "mikerosoft:save", game, data: JSON.stringify(snapshot()) });
  }
  const schedule = () => { if (!writing && !timer) timer = setTimeout(push, 300); };

  // Mirror every change the game makes.
  const proto = Storage.prototype;
  for (const fn of ["setItem", "removeItem", "clear"]) {
    const orig = proto[fn];
    proto[fn] = function () {
      const r = orig.apply(this, arguments);
      if (this === ls) schedule();
      return r;
    };
  }
  window.addEventListener("pagehide", () => { if (timer) { clearTimeout(timer); push(); } });

  window.addEventListener("message", (e) => {
    const d = e.data;
    if (e.origin !== LAUNCHER || !d || d.type !== "mikerosoft:data" || d.game !== game) return;
    if (!d.data) { schedule(); return; }
    let saved;
    try { saved = JSON.parse(d.data); } catch (err) { return; }
    const theirs = Number(saved[STAMP] || 0), ours = Number(ls.getItem(STAMP) || 0);
    if (theirs > ours && !sessionStorage.getItem(RELOADED)) {
      writing = true;
      try {
        ls.clear();
        for (const k in saved) ls.setItem(k, saved[k]);
      } finally { writing = false; }
      sessionStorage.setItem(RELOADED, "1");
      location.reload();
    } else if (ours > theirs) {
      schedule();
    }
  });
  post({ type: "mikerosoft:load", game });
})();

// Sound for Fifteen-Two Fever, all synthesized (no files): effects plus a laid-back 70s lounge loop.
// Browsers only allow audio after a tap, so the start screen calls Sfx.start() from its button.
window.Sfx = (() => {
  let ctx = null, master = null, fxBus = null, musicBus = null;
  let on = true, musicOn = true, musicTimer = 0, nextBar = 0, bar = 0;

  // iPhone: the silent switch mutes web audio unless the page plays as media.
  // audioSession "playback" fixes that on newer Safari; a silent looping <audio> covers older ones.
  let keepAlive = null;
  function iosUnmute() {
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* not supported */ }
    if (!keepAlive) {
      // 0.1 s of silence as a WAV data URL.
      const n = 800, buf = new Uint8Array(44 + n);
      const dv = new DataView(buf.buffer);
      const w = (o, s) => [...s].forEach((c, i) => buf[o + i] = c.charCodeAt(0));
      w(0, "RIFF"); dv.setUint32(4, 36 + n, true); w(8, "WAVEfmt "); dv.setUint32(16, 16, true);
      dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true);
      dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); w(36, "data"); dv.setUint32(40, n, true); buf.fill(128, 44);
      let bin = ""; buf.forEach((b) => (bin += String.fromCharCode(b)));
      keepAlive = new Audio("data:audio/wav;base64," + btoa(bin));
      keepAlive.loop = true;
      keepAlive.setAttribute("playsinline", "");
    }
    const p = keepAlive.play(); if (p) p.catch(() => {});
  }

  const ac = () => {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.9;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
      fxBus = ctx.createGain(); fxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = 0.32; musicBus.connect(master);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  };

  function noise(dur, freq, q, gain, when = 0, bus = fxBus, type = "bandpass") {
    const c = ac(); if (!c) return;
    const t = c.currentTime + Math.max(0, when);
    const len = Math.max(1, Math.ceil(c.sampleRate * dur));
    const b = c.createBuffer(1, len, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = b;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(bus);
    src.start(t);
  }

  function tone(freq, dur, type = "sine", gain = 0.2, when = 0, slideTo, bus = fxBus, attack = 0.01) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + Math.max(0, when);
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // ---- Music: a mellow electric-piano lounge groove, 96 bpm, four chords looping. ----
  const BPM = 96, BEAT = 60 / BPM;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // Am9, D9, Gmaj9, Cmaj7 -> E7(#9) turnaround every 4th time round.
  const CHORDS = [[57, 60, 64, 67, 71], [50, 57, 60, 64, 66], [55, 59, 62, 66, 69], [48, 55, 59, 64, 67]];
  const TURN = [52, 56, 59, 62, 67];
  function epiano(m, at, dur, vel) {
    const f = mtof(m), t = at - ctx.currentTime;
    // A soft Rhodes-ish note: sine body plus a quick bell partial.
    tone(f, dur, "sine", 0.09 * vel, t, null, musicBus, 0.01);
    tone(f * 2, dur * 0.5, "triangle", 0.025 * vel, t, null, musicBus, 0.005);
    tone(f * 7, 0.12, "sine", 0.008 * vel, t, null, musicBus, 0.002);
  }
  function scheduleBar(t0) {
    const n = bar % 16;
    const chord = n === 15 ? TURN : CHORDS[n % 4];
    const rel = (b) => t0 + b * BEAT - ctx.currentTime;
    const root = chord[0];
    // Chord stabs: on 1 and the "and" of 2, a bit laid back.
    chord.forEach((m, i) => { epiano(m, t0 + 0.01 * i, BEAT * 1.6, 0.8); epiano(m, t0 + BEAT * 1.5 + 0.01 * i, BEAT * 1.2, 0.55); });
    // Walking bass.
    [[root - 12, 0], [root - 12, 1.5], [root - 5, 2.5], [root - 10, 3]].forEach(([m, b]) => {
      tone(mtof(m), BEAT * 0.9, "triangle", 0.22, rel(b), null, musicBus, 0.01);
      tone(mtof(m), BEAT * 0.5, "sine", 0.18, rel(b), null, musicBus, 0.005);
    });
    // Brushed hats and a soft kick.
    for (let i = 0; i < 8; i++) noise(i % 2 ? 0.05 : 0.08, 8000, 0.7, i % 2 ? 0.05 : 0.09, t0 + i * BEAT / 2 - ctx.currentTime, musicBus, "highpass");
    [0, 2].forEach((b) => tone(110, 0.22, "sine", 0.35, rel(b), 45, musicBus, 0.003));
    [1, 3].forEach((b) => noise(0.16, 1800, 0.6, 0.07, t0 + b * BEAT - ctx.currentTime, musicBus));
    bar++;
  }
  function musicLoop() {
    if (!ctx || !musicOn || !on) return;
    while (nextBar < ctx.currentTime + 0.6) {
      scheduleBar(nextBar);
      nextBar += BEAT * 4;
    }
  }
  function startMusic() {
    if (!ac() || !musicOn || !on || musicTimer) return;
    nextBar = ctx.currentTime + 0.15;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(0.32, ctx.currentTime);
    musicTimer = setInterval(musicLoop, 150);
    musicLoop();
  }
  function stopMusic() {
    clearInterval(musicTimer); musicTimer = 0;
    if (ctx) { musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.1); }
  }
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) { stopMusic(); ctx.suspend(); }
    else if (on) { ctx.resume(); if (musicOn) startMusic(); }
  });

  const api = {
    get enabled() { return on; },
    set enabled(v) { on = !!v; if (!on) { stopMusic(); if (master) master.gain.value = 0; } else if (master) { master.gain.value = 0.9; } },
    get music() { return musicOn; },
    set music(v) { musicOn = !!v; if (musicOn && on && ctx) startMusic(); else stopMusic(); },
    // Call from a tap: turns audio on (also past the iPhone silent switch) and starts the music.
    start() { if (!on) return; iosUnmute(); ac(); if (musicOn) startMusic(); },
    unlock() { if (on) { iosUnmute(); ac(); if (musicOn && !musicTimer) startMusic(); } },
    flip(when = 0) { if (on) { noise(0.06, 2600, 1.1, 0.7, when); noise(0.03, 5000, 1, 0.3, when + 0.02); } },
    shuffle() { if (on) for (let i = 0; i < 14; i++) noise(0.04, 2200 + Math.random() * 1500, 1.2, 0.35, i * 0.035); },
    tick(when = 0) { if (on) tone(1600, 0.04, "square", 0.06, when); },
    hold(up) { if (on) { tone(up ? 660 : 440, 0.08, "triangle", 0.22); tone(up ? 990 : 660, 0.06, "sine", 0.08, 0.03); } },
    click() { if (on) { tone(520, 0.05, "triangle", 0.15); noise(0.02, 3000, 1, 0.15); } },
    clunk() {
      if (!on) return;
      tone(140, 0.25, "square", 0.2, 0, 60);
      noise(0.14, 700, 0.8, 0.8);
      tone(90, 0.35, "sine", 0.4, 0.02, 50);
      for (let i = 0; i < 10; i++) tone(1400 + (i % 3) * 200, 0.03, "square", 0.04, 0.12 + i * 0.045);
    },
    count(n) { if (on) { tone(523 * Math.pow(2, Math.min(n, 12) / 12), 0.14, "triangle", 0.22); tone(1046 * Math.pow(2, Math.min(n, 12) / 12), 0.08, "sine", 0.06); } },
    place() { if (on) { tone(784, 0.18, "triangle", 0.25); tone(1175, 0.25, "triangle", 0.18, 0.07); } },
    cross() { if (on) { noise(0.18, 900, 0.7, 0.6); tone(200, 0.2, "sawtooth", 0.1, 0, 120); } },
    chime() {
      if (!on) return;
      [523, 659, 784, 1047, 1319].forEach((f, i) => { tone(f, 0.55, "triangle", 0.2, i * 0.08); tone(f * 2, 0.3, "sine", 0.06, i * 0.08); });
    },
    miss() { if (on) { tone(330, 0.3, "sawtooth", 0.1, 0, 220); tone(247, 0.5, "sawtooth", 0.1, 0.25, 160); } },
    fever() {
      if (!on) return;
      [392, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, 0.24, "square", 0.1, i * 0.1));
      noise(0.7, 6000, 0.5, 0.2, 0.1);
    },
    coins(n = 8) { if (on) for (let i = 0; i < n; i++) { tone(2000 + Math.random() * 800, 0.09, "triangle", 0.12, i * 0.07); } },
    jingle() { if (on) [523, 659, 784, 988, 1047].forEach((f, i) => tone(f, 0.3, "triangle", 0.18, i * 0.09)); },
  };
  return api;
})();

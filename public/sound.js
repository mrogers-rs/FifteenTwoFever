// Little synthesized sounds, no files: card flip, slot clunk, counter tick, disco chime, miss.
window.Sfx = (() => {
  let ctx = null;
  let on = true;
  const ac = () => {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  };

  function noise(dur, freq, q, gain, when = 0) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + when;
    const len = Math.ceil(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
  }

  function tone(freq, dur, type = "sine", gain = 0.2, when = 0, slideTo) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + when;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }

  const api = {
    set enabled(v) { on = !!v; },
    get enabled() { return on; },
    unlock() { if (on) ac(); },
    flip(when = 0) { if (on) noise(0.07, 2400, 1.2, 0.5, when); },
    clunk() {
      if (!on) return;
      tone(140, 0.25, "square", 0.18, 0, 60);
      noise(0.12, 700, 0.8, 0.6);
      tone(90, 0.3, "sine", 0.3, 0.02, 50);
    },
    tick(when = 0) { if (on) tone(1800, 0.03, "square", 0.05, when); },
    chime() {
      if (!on) return;
      [523, 659, 784, 1047, 1319].forEach((f, i) => { tone(f, 0.5, "triangle", 0.16, i * 0.08); tone(f * 2, 0.3, "sine", 0.05, i * 0.08); });
    },
    miss() { if (on) { tone(330, 0.3, "sawtooth", 0.08, 0, 220); tone(247, 0.45, "sawtooth", 0.08, 0.25, 160); } },
    fever() {
      if (!on) return;
      [392, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, "square", 0.08, i * 0.1));
      noise(0.6, 6000, 0.5, 0.15, 0.1);
    },
    coins(n = 8) { if (on) for (let i = 0; i < n; i++) { tone(2000 + Math.random() * 800, 0.08, "triangle", 0.08, i * 0.07); } },
  };
  return api;
})();

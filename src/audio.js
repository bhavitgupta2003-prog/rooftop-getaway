// Rooftop Getaway audio: synthesized sound effects, generative music and spoken radio lines.
// No audio files: everything is made with the Web Audio API, and voices use the browser's
// built-in speech (speechSynthesis), so it works offline and costs nothing.

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// Spoken radio is off by default: players found the robot voice distracting. It can still be
// switched on with the Voice button. rg_audio2 resets anyone who had it on from an older build.
export const settings = { music: true, sfx: true, voice: false, ...store.get('rg_audio2', {}) };
export function setSetting(key, on) {
  settings[key] = on;
  store.set('rg_audio2', settings);
  if (key === 'music') Music.apply();
  if (key === 'sfx' && ambBus) ambBus.gain.setTargetAtTime(on ? 1 : 0, ac.currentTime, 0.2);
  if (key === 'voice' && !on) Voice.stop();
}

let ac = null, master, sfxBus, musicBus, echo, verb, ambBus, pumpBus, panL, panR;
const rnd = (a, b) => a + Math.random() * (b - a);

function build() {
  ac = new (window.AudioContext || window.webkitAudioContext)();
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4;
  master = ac.createGain(); master.gain.value = 0.9;
  master.connect(comp).connect(ac.destination);
  sfxBus = ac.createGain(); sfxBus.gain.value = 1; sfxBus.connect(master);
  musicBus = ac.createGain(); musicBus.gain.value = 0; musicBus.connect(master);
  // a short echo shared by coins, arps and radio blips
  echo = ac.createDelay(1); echo.delayTime.value = 0.19;
  const fb = ac.createGain(); fb.gain.value = 0.28;
  const wet = ac.createGain(); wet.gain.value = 0.3;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
  echo.connect(lp).connect(fb).connect(echo); lp.connect(wet).connect(master);
  // open-air reverb: a generated impulse (decaying stereo noise) so sounds sit in a space
  const len = Math.floor(ac.sampleRate * 2.2), ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
  const conv = ac.createConvolver(); conv.buffer = ir;
  verb = ac.createGain(); verb.gain.value = 1;
  const verbOut = ac.createGain(); verbOut.gain.value = 0.32;
  verb.connect(conv).connect(verbOut).connect(master);
  const mSend = ac.createGain(); mSend.gain.value = 0.35; musicBus.connect(mSend).connect(verb);
  const sSend = ac.createGain(); sSend.gain.value = 0.12; sfxBus.connect(sSend).connect(verb);
  ambBus = ac.createGain(); ambBus.gain.value = settings.sfx ? 1 : 0; ambBus.connect(master);
  // music layers that "pump": they dip on every kick drum and swell back (sidechain feel)
  pumpBus = ac.createGain(); pumpBus.gain.value = 1; pumpBus.connect(musicBus);
  // the arpeggio bounces between left and right so the music feels wide on headphones
  panL = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain();
  panR = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain();
  if (panL.pan) { panL.pan.value = -0.5; panR.pan.value = 0.5; }
  panL.connect(pumpBus); panR.connect(pumpBus);
}

// Browsers only allow sound after the player touches the page.
export function unlock() {
  try {
    if (!ac) build();
    if (ac.state === 'suspended') ac.resume();
    Voice.prime();
  } catch { /* no audio on this device */ }
}

// ---------------------------------------------------------------- building blocks
function osc(type, f0, f1, t, dur, vol, out = sfxBus, { attack = 0.004, toEcho = 0, filter = null } = {}) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o;
  if (filter) { const f = ac.createBiquadFilter(); f.type = filter.type; f.frequency.value = filter.freq; f.Q.value = filter.q ?? 1; node.connect(f); node = f; }
  node.connect(g).connect(out);
  if (toEcho) { const e = ac.createGain(); e.gain.value = toEcho; g.connect(e).connect(echo); }
  o.start(t); o.stop(t + dur + 0.05);
}

let noiseBuf = null;
function noise(t, dur, vol, { type = 'bandpass', f0 = 1200, f1 = f0, q = 1, out = sfxBus, attack = 0.005 } = {}) {
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 1.5, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = noiseBuf; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
}

const ready = () => ac && settings.sfx;
const now = () => ac.currentTime + 0.005;

// ---------------------------------------------------------------- sound effects
let coinChain = 0, lastCoin = 0;
export const Sfx = {
  ui() { if (!ready()) return; osc('triangle', 1400, 1100, now(), 0.06, 0.06); },
  select() { if (!ready()) return; const t = now(); osc('triangle', 660, 660, t, 0.07, 0.07); osc('triangle', 990, 990, t + 0.06, 0.1, 0.06, sfxBus, { toEcho: 0.4 }); },
  jump() { // shoe scuff on the push-off, a swish of clothes, a short breath, and a soft tone for feedback
    if (!ready()) return; const t = now(), d = rnd(0.92, 1.08);
    noise(t, 0.05, 0.12, { type: 'highpass', f0: 2600 * d, f1: 4200 });
    osc('sine', 120 * d, 60, t, 0.07, 0.12);
    noise(t + 0.02, 0.24, 0.09, { type: 'bandpass', f0: 380 * d, f1: 1500, q: 0.9 });
    noise(t + 0.01, 0.16, 0.035, { type: 'bandpass', f0: 1100 * d, f1: 900, q: 2.5 });
    osc('triangle', 330 * d, 520 * d, t, 0.1, 0.035);
  },
  land(heavy = 0.5) { // body weight onto the roof: thump, grit under the shoes, clothes settling
    if (!ready()) return; const t = now(), k = 0.6 + heavy * 0.6;
    osc('sine', 130, 42, t, 0.16, 0.2 * k);
    noise(t, 0.12, 0.1 * k, { type: 'lowpass', f0: 2600, f1: 500 });
    noise(t + 0.03, 0.12, 0.04, { type: 'bandpass', f0: 4200, q: 1.2 });
    noise(t + 0.04, 0.18, 0.035, { type: 'bandpass', f0: 600, f1: 300, q: 1 });
  },
  step(vol = 1, heavy = false, wet = 0) { // one footfall; boots are lower and harder
    if (!ready() || vol < 0.03) return; const t = now(), d = rnd(0.85, 1.15);
    osc('sine', (heavy ? 85 : 110) * d, 45, t, 0.06, (heavy ? 0.13 : 0.08) * vol);
    noise(t, heavy ? 0.06 : 0.045, (heavy ? 0.09 : 0.06) * vol, { type: 'bandpass', f0: (heavy ? 1100 : 1800) * d, q: 1.1 });
    if (wet > 0.1) noise(t + 0.01, 0.09, 0.05 * vol * wet, { type: 'highpass', f0: 3000 * d, f1: 1800 });
  },
  slide() { if (!ready()) return; const t = now(); noise(t, 0.34, 0.12, { type: 'bandpass', f0: 3200, f1: 700, q: 0.8 }); osc('sine', 90, 60, t, 0.2, 0.06); },
  coin() {
    if (!ready()) return; const t = now();
    coinChain = t - lastCoin < 1.4 ? Math.min(coinChain + 1, 8) : 0; lastCoin = t;
    const k = Math.pow(2, coinChain / 12 * 2); // each coin in a quick chain rings a tone higher
    osc('sine', 988 * k, 988 * k, t, 0.09, 0.1, sfxBus, { toEcho: 0.3 });
    osc('triangle', 1319 * k, 1319 * k, t + 0.07, 0.22, 0.09, sfxBus, { toEcho: 0.5 });
  },
  clean(streak = 1) {
    if (!ready()) return; const t = now();
    const steps = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const f = 523 * Math.pow(2, steps[Math.min(streak - 1, steps.length - 1)] / 12); // climbs with the streak
    osc('triangle', f, f, t, 0.12, 0.08, sfxBus, { toEcho: 0.35 });
  },
  perfect() { if (!ready()) return; const t = now(); [784, 988, 1175, 1568].forEach((f, i) => osc('triangle', f, f, t + i * 0.045, 0.16, 0.07, sfxBus, { toEcho: 0.4 })); },
  charge() { if (!ready()) return; const t = now(); [523, 659, 784, 1047].forEach((f, i) => osc('square', f, f, t + i * 0.06, 0.12, 0.05, sfxBus, { toEcho: 0.5, filter: { type: 'lowpass', freq: 3000 } })); },
  dash() {
    if (!ready()) return; const t = now();
    noise(t, 0.45, 0.2, { type: 'bandpass', f0: 600, f1: 5000, q: 0.7 });
    osc('sawtooth', 110, 440, t, 0.3, 0.07, sfxBus, { filter: { type: 'lowpass', freq: 1800 } });
    osc('sine', 60, 40, t, 0.25, 0.18);
  },
  brake() { if (!ready()) return; const t = now(); noise(t, 0.35, 0.1, { type: 'bandpass', f0: 4200, f1: 1600, q: 6 }); },
  hit() {
    if (!ready()) return; const t = now();
    osc('square', 220, 55, t, 0.22, 0.12, sfxBus, { filter: { type: 'lowpass', freq: 1400 } });
    noise(t, 0.16, 0.22, { type: 'lowpass', f0: 2200, f1: 300 });
    osc('sine', 90, 40, t, 0.25, 0.2);
  },
  fall() { if (!ready()) return; const t = now(); osc('sine', 1200, 180, t, 0.7, 0.08); osc('triangle', 600, 90, t, 0.7, 0.05); },
  caught() {
    if (!ready()) return; const t = now();
    for (let i = 0; i < 3; i++) { osc('square', 960, 960, t + i * 0.22, 0.1, 0.06); osc('square', 720, 720, t + i * 0.22 + 0.11, 0.1, 0.06); }
    osc('sine', 80, 30, t, 0.6, 0.25);
  },
  flip() { if (!ready()) return; const t = now(); noise(t, 0.38, 0.12, { type: 'bandpass', f0: 500, f1: 2600, q: 1.2 }); osc('triangle', 330, 660, t, 0.3, 0.05); },
  trick(n = 1) { if (!ready()) return; const t = now(); const base = n > 1 ? 659 : 523; [0, 4, 7, 12].forEach((st, i) => { const f = base * Math.pow(2, st / 12); osc('square', f, f, t + i * 0.05, 0.14, 0.05, sfxBus, { toEcho: 0.5, filter: { type: 'lowpass', freq: 3500 } }); }); },
  sloppy() { if (!ready()) return; const t = now(); osc('sawtooth', 300, 120, t, 0.25, 0.07, sfxBus, { filter: { type: 'lowpass', freq: 1200 } }); noise(t, 0.15, 0.12, { type: 'lowpass', f0: 1200 }); },
  roll() { if (!ready()) return; const t = now(); osc('sine', 110, 50, t, 0.15, 0.16); noise(t, 0.32, 0.08, { type: 'bandpass', f0: 900, f1: 400, q: 0.8 }); },
  vault() { if (!ready()) return; const t = now(); osc('sine', 260, 120, t, 0.08, 0.12); noise(t + 0.02, 0.22, 0.07, { type: 'highpass', f0: 1800, f1: 4000 }); },
  climb() { if (!ready()) return; const t = now(); osc('sine', 120, 80, t, 0.1, 0.12); osc('sine', 150, 90, t + 0.14, 0.1, 0.1); },
  slowmo() { if (!ready()) return; const t = now(); noise(t, 1.1, 0.16, { type: 'bandpass', f0: 3200, f1: 160, q: 1.4 }); osc('sine', 520, 55, t, 1.1, 0.12); },
  gunshot() { if (!ready()) return; const t = now(); noise(t, 1.2, 0.4, { type: 'lowpass', f0: 2600, f1: 120, attack: 0.002 }); osc('sine', 140, 28, t, 1.1, 0.34, sfxBus, { attack: 0.002 }); osc('square', 90, 30, t, 0.5, 0.06, sfxBus, { toEcho: 0.7, filter: { type: 'lowpass', freq: 700 } }); },
  smash(mat = 'wood') { // one crunch, coloured by what broke
    if (!ready()) return; const t = now();
    osc('sine', 150, 40, t, 0.25, 0.22);
    if (mat === 'glass') { noise(t, 0.5, 0.22, { type: 'highpass', f0: 3000, f1: 6000 }); [2637, 3136, 3951, 2349].forEach((f, i) => osc('triangle', f, f * 0.97, t + 0.03 + i * 0.05, 0.18, 0.04, sfxBus, { toEcho: 0.4 })); }
    else if (mat === 'metal') { noise(t, 0.3, 0.18, { type: 'bandpass', f0: 1800, f1: 900, q: 3 }); osc('square', 420, 380, t, 0.35, 0.05, sfxBus, { toEcho: 0.3, filter: { type: 'lowpass', freq: 2500 } }); }
    else if (mat === 'clay') { noise(t, 0.35, 0.22, { type: 'bandpass', f0: 1400, f1: 600, q: 1.2 }); noise(t + 0.05, 0.4, 0.1, { type: 'lowpass', f0: 900, f1: 300 }); }
    else if (mat === 'card') { noise(t, 0.25, 0.26, { type: 'lowpass', f0: 1400, f1: 300 }); noise(t + 0.04, 0.18, 0.1, { type: 'bandpass', f0: 2400, f1: 1200, q: 1 }); }
    else if (mat === 'powder') { noise(t, 0.6, 0.2, { type: 'lowpass', f0: 2400, f1: 400 }); osc('triangle', 660, 990, t + 0.05, 0.2, 0.05, sfxBus, { toEcho: 0.5 }); }
    else { noise(t, 0.3, 0.24, { type: 'bandpass', f0: 900, f1: 300, q: 0.9 }); osc('square', 110, 60, t, 0.15, 0.08, sfxBus, { filter: { type: 'lowpass', freq: 900 } }); }
  },
  splash() { if (!ready()) return; const t = now(); noise(t, 0.3, 0.12, { type: 'bandpass', f0: 2600, f1: 900, q: 0.8 }); },
  impact() { if (!ready()) return; const t = now(); osc('sine', 180, 36, t, 0.5, 0.3); noise(t, 0.5, 0.2, { type: 'lowpass', f0: 1800, f1: 150 }); },
  shell() { if (!ready()) return; const t = now() + 0.35; [3300, 2900, 3150].forEach((f, i) => osc('triangle', f, f * 0.98, t + i * 0.17, 0.09, 0.03 / (i + 1))); },
  thunder() { if (!ready()) return; const t = now(); noise(t, 2.4, 0.22, { type: 'lowpass', f0: 520, f1: 70, attack: 0.03 }); osc('sine', 60, 30, t, 2, 0.1); },
  comboUp(m = 2) { if (!ready()) return; const t = now(); const base = 440 * Math.pow(2, (m - 2) / 6); [0, 7, 12].forEach((st, i) => osc('triangle', base * Math.pow(2, st / 12), base * Math.pow(2, st / 12), t + i * 0.05, 0.15, 0.07, sfxBus, { toEcho: 0.4 })); },
  zip() { if (!ready()) return; const t = now(); noise(t, 0.9, 0.1, { type: 'bandpass', f0: 4200, f1: 1800, q: 3 }); osc('sawtooth', 1400, 900, t, 0.8, 0.015, sfxBus, { filter: { type: 'lowpass', freq: 3000 } }); },
  alert() { if (!ready()) return; const t = now(); osc('square', 1320, 1320, t, 0.07, 0.06); osc('square', 1760, 1760, t + 0.09, 0.09, 0.06); },
  flap() { if (!ready()) return; const t = now(); for (let i = 0; i < 4; i++) noise(t + i * 0.06, 0.05, 0.05, { type: 'bandpass', f0: 1600, q: 1.5 }); },
  closeCall() { if (!ready()) return; const t = now(); noise(t, 0.4, 0.08, { type: 'highpass', f0: 1500, f1: 6000 }); osc('triangle', 440, 880, t, 0.25, 0.06); },
  heartbeat() { if (!ready()) return; const t = now(); osc('sine', 70, 45, t, 0.12, 0.22); osc('sine', 70, 45, t + 0.16, 0.12, 0.16); },
  radio() { if (!ready()) return; const t = now(); noise(t, 0.16, 0.06, { type: 'bandpass', f0: 2400, q: 3 }); osc('square', 1800, 1800, t + 0.02, 0.05, 0.02); },
  count(go) { if (!ready()) return; const t = now(); const f = go ? 988 : 494; osc('square', f, f, t, go ? 0.4 : 0.14, 0.07, sfxBus, { filter: { type: 'lowpass', freq: 2500 } }); },
  win() {
    if (!ready()) return; const t = now();
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => osc('triangle', f, f, t + i * 0.1, i === 5 ? 0.6 : 0.14, 0.09, sfxBus, { toEcho: 0.4 }));
    osc('sawtooth', 131, 131, t + 0.5, 0.6, 0.04, sfxBus, { filter: { type: 'lowpass', freq: 900 } });
  },
  speedUp() { // a rising whoosh and a bright two-note chime when the run gets faster
    if (!ready()) return; const t = now();
    noise(t, 0.7, 0.14, { type: 'bandpass', f0: 400, f1: 5200, q: 1.6, attack: 0.25 });
    osc('sawtooth', 220, 880, t, 0.6, 0.035, sfxBus, { attack: 0.3, filter: { type: 'lowpass', freq: 2600 } });
    osc('triangle', 1175, 1175, t + 0.55, 0.22, 0.07, sfxBus, { toEcho: 0.5 });
    osc('triangle', 1568, 1568, t + 0.66, 0.35, 0.07, sfxBus, { toEcho: 0.5 });
  },
  lose() { if (!ready()) return; const t = now(); [392, 370, 349, 262].forEach((f, i) => osc('triangle', f, f * (i === 3 ? 0.8 : 1), t + i * 0.22, 0.3, 0.08)); },
};

// ---------------------------------------------------------------- helicopter
// A real-sounding chopper instead of a burst of noise: rotor blade slaps scheduled ahead of time
// (two blades, one slap louder than the other, ~11 a second), each a low "whomp" with a little
// air crack on top, over a turbine whine, a tail-rotor buzz and the wind of the downwash.
// start() when it comes into view, lift() as it takes off, stop() fades it away.
export const Heli = {
  cur: null,
  start() {
    if (!ready() || this.cur) return;
    const t = ac.currentTime, bus = ac.createGain();
    bus.gain.setValueAtTime(0.0001, t); bus.gain.exponentialRampToValueAtTime(0.75, t + 1.4); bus.connect(sfxBus);
    const h = { bus, rate: 10.8, nextT: t + 0.05, blade: 0, loops: [] };
    const tone = (type, f, vol, lp) => {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.value = vol;
      let n = o; if (lp) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; o.connect(fl); n = fl; }
      n.connect(g).connect(bus); o.start(t); h.loops.push(o); return o;
    };
    h.whine = [tone('sine', 1960, 0.0045), tone('sine', 2940, 0.0025)];          // the turbine
    const tail = tone('sawtooth', 46, 0.018, 320);                                  // tail rotor buzz
    const wob = ac.createOscillator(), wg = ac.createGain(); wob.frequency.value = 0.7; wg.gain.value = 3;
    wob.connect(wg).connect(tail.frequency); wob.start(t); h.loops.push(wob);
    if (!noiseBuf) noise(t, 0.01, 0.0001, {}); // makes the shared noise buffer
    const wash = ac.createBufferSource(), wf = ac.createBiquadFilter(), wgn = ac.createGain();
    wash.buffer = noiseBuf; wash.loop = true; wf.type = 'lowpass'; wf.frequency.value = 520; wgn.gain.value = 0.06;
    wash.connect(wf).connect(wgn).connect(bus); wash.start(t); h.loops.push(wash);
    h.timer = setInterval(() => {
      while (h.nextT < ac.currentTime + 0.12) {
        const at = h.nextT, strong = h.blade++ % 2 === 0, v = strong ? 1 : 0.6;
        noise(at, 0.09, 0.17 * v, { type: 'lowpass', f0: 300, f1: 90, out: bus, attack: 0.005 });
        osc('sine', 74, 44, at, 0.1, 0.24 * v, bus, { attack: 0.004 });
        if (strong) noise(at + 0.005, 0.03, 0.03, { type: 'bandpass', f0: 1600, q: 1.3, out: bus, attack: 0.002 });
        h.nextT += 1 / h.rate;
      }
    }, 25);
    this.cur = h;
  },
  lift() { // full power: faster, louder, the whine climbs
    const h = this.cur; if (!h) return;
    const t = ac.currentTime; h.rate = 12;
    h.bus.gain.setTargetAtTime(1, t, 0.25);
    h.whine.forEach((o) => o.frequency.setTargetAtTime(o.frequency.value * 1.12, t, 0.6));
  },
  stop(fade = 1.5) {
    const h = this.cur; if (!h) return;
    this.cur = null;
    const t = ac.currentTime;
    h.bus.gain.cancelScheduledValues(t); h.bus.gain.setTargetAtTime(0.0001, t, Math.max(0.02, fade / 4));
    setTimeout(() => { clearInterval(h.timer); h.loops.forEach((o) => { try { o.stop(); } catch { /* already stopped */ } }); h.bus.disconnect(); }, fade * 1000 + 300);
  },
};

// ---------------------------------------------------------------- music
// An upbeat street-runner groove, all synthesized: swung hip-hop drums with claps, a bouncy
// bassline, off-beat chord stabs and a steel-drum hook. Bright major key (F G Em Am, IV-V-iii-vi).
// Each world is transposed; the tempo rises with your speed; the Hunter closing in adds layers.
const PROG = [[53, 57, 60, 64], [55, 59, 62, 65], [52, 55, 59, 62], [57, 60, 64, 67]]; // Fmaj7 G7 Em7 Am7
const LEVEL_KEY = [0, 2, -3];
// the hook: [step, midi, length in 16ths]; bars 1-4 ask, bars 5-8 answer
const HOOK = [
  [[0, 79, 2], [2, 81, 2], [4, 84, 3], [7, 81, 1], [8, 79, 2], [10, 76, 2], [12, 79, 4]],
  [[0, 74, 2], [2, 76, 2], [4, 79, 3], [7, 76, 1], [8, 74, 2], [10, 72, 2], [12, 74, 3], [15, 76, 1]],
  [[0, 79, 2], [2, 81, 2], [4, 84, 2], [6, 86, 2], [8, 84, 2], [10, 81, 2], [12, 79, 2], [14, 76, 2]],
  [[0, 76, 3], [3, 74, 1], [4, 72, 4], [10, 74, 1], [11, 76, 1], [12, 79, 4]],
  [[0, 84, 2], [2, 81, 2], [4, 79, 2], [6, 81, 2], [8, 84, 3], [11, 86, 1], [12, 84, 4]],
  [[0, 86, 2], [2, 84, 2], [4, 81, 2], [6, 79, 2], [8, 81, 4], [14, 79, 2]],
  [[0, 76, 2], [2, 79, 2], [4, 76, 2], [6, 74, 2], [8, 76, 2], [10, 79, 2], [12, 81, 2], [14, 83, 2]],
  [[0, 84, 4], [6, 81, 2], [8, 79, 2], [10, 76, 2], [12, 72, 4]],
];
const BASS = [[0, 0, 3], [3, 0, 1], [6, 12, 2], [8, 0, 2], [11, 7, 1], [14, 0, 2]]; // [step, interval, length]
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

// steel drum: a sine with a bright, quickly fading overtone
function pan(f, t, dur, vol, out) {
  osc('sine', f, f, t, dur, vol, out, { attack: 0.003, toEcho: 0.22 });
  osc('sine', f * 2, f * 2, t, dur * 0.45, vol * 0.42, out, { attack: 0.002 });
  osc('triangle', f * 3.01, f * 3.01, t, dur * 0.2, vol * 0.12, out, { attack: 0.002 });
}
function clap(t, vol, out) {
  for (let k = 0; k < 3; k++) noise(t + k * 0.011, 0.02, vol * 0.7, { type: 'bandpass', f0: 1500, q: 1.2, out, attack: 0.001 });
  noise(t + 0.033, 0.16, vol, { type: 'bandpass', f0: 1300, f1: 1000, q: 1, out, attack: 0.002 });
}

export const Music = {
  mode: 'off', bpm: 100, baseBpm: 100, speed: 1, step: 0, nextT: 0, timer: null, intensity: 0, ducked: false, paused: false, loops: 0,
  play(mode, level = 0) {
    if (!ac) return;
    this.mode = mode; this.level = level; this.bpm = mode === 'menu' ? 98 : [104, 108, 112][level] || 104;
    this.baseBpm = this.bpm; this.speed = 1; this.loops = 0;
    this.step = 0; this.nextT = ac.currentTime + 0.08; this.intensity = 0; this.paused = false;
    if (!this.timer) this.timer = setInterval(() => this.tick(), 25);
    this.apply();
  },
  stop() { this.mode = 'off'; this.apply(); },
  pause(p) { this.paused = p; this.apply(); },
  duck(d) { this.ducked = d; this.apply(); },
  setIntensity(v) { this.intensity = Math.max(0, Math.min(1, v)); },
  // running speed (1 = level start, 1.3 = top speed) pushes the tempo up with it
  setSpeed(k) { if (this.mode !== 'level') return; this.speed = k; this.bpm = this.baseBpm * (1 + (k - 1) * 0.5); },
  apply() {
    if (!ac) return;
    const on = settings.music && this.mode !== 'off';
    const target = !on ? 0 : this.paused ? 0.12 : this.ducked ? 0.22 : this.mode === 'menu' ? 0.46 : 0.42;
    musicBus.gain.cancelScheduledValues(ac.currentTime);
    musicBus.gain.setTargetAtTime(target, ac.currentTime, 0.15);
  },
  tick() {
    if (!ac || this.mode === 'off' || !settings.music) return;
    const spb = 60 / this.bpm / 4; // one 16th note
    while (this.nextT < ac.currentTime + 0.12) {
      if (this.nextT < ac.currentTime - 0.2) this.nextT = ac.currentTime + 0.02; // tab was hidden
      const swing = this.step % 2 ? spb * 0.16 : 0; // lazy off-beat 16ths: the hip-hop bounce
      this.playStep(this.step, this.nextT + swing, spb);
      this.nextT += spb; this.step = (this.step + 1) % 128;
      if (this.step === 0) this.loops++;
    }
  },
  playStep(s, t, spb) {
    const bar = Math.floor(s / 16), i = s % 16, menu = this.mode === 'menu';
    const key = menu ? 0 : LEVEL_KEY[this.level] || 0;
    const chord = PROG[bar % 4].map((n) => n + key), root = chord[0] - 24;
    const I = this.paused ? 0 : this.intensity;
    const S = menu ? 0 : Math.max(0, Math.min(1, (this.speed - 1) / 0.3)); // 0 at the start, 1 at top speed
    const intro = !menu && this.loops === 0 && bar < 2; // first two bars: drums and bass only, then the hook drops

    // drums
    const kick = i === 0 || i === 6 || i === 10 || (I > 0.55 && i === 14) || (S > 0.6 && i === 3);
    if (kick) {
      osc('sine', 150, 42, t, 0.24, 0.42, musicBus);
      osc('triangle', 600, 90, t, 0.03, 0.06, musicBus);
      pumpBus.gain.cancelScheduledValues(t);
      pumpBus.gain.setValueAtTime(0.5, t);
      pumpBus.gain.linearRampToValueAtTime(1, t + spb * 2.4);
    }
    if (i === 4 || i === 12) { clap(t, menu ? 0.09 : 0.12, musicBus); osc('triangle', 210, 160, t, 0.08, 0.07, musicBus); }
    if (bar % 4 === 3 && i >= 13 && (S > 0.4 || bar === 7)) clap(t, 0.06 + (i - 13) * 0.02, musicBus); // fill into the next phrase
    if (i % 2 === 0 || S > 0.3 || I > 0.4) noise(t, 0.03, i % 4 === 2 ? 0.035 : 0.022, { type: 'highpass', f0: 8500, out: musicBus });
    if (i === 14) noise(t, 0.2, 0.03, { type: 'highpass', f0: 7000, out: musicBus }); // open hat
    if (!menu && (S > 0.5 || I > 0.6) && i % 2 === 1) noise(t, 0.05, 0.018, { type: 'bandpass', f0: 6000, q: 2, out: musicBus }); // shaker

    // bass: bouncy and round, ducking under the kick
    for (const [st, iv, len] of BASS) if (st === i) {
      const f = midi(root + iv);
      osc('sawtooth', f, f, t, spb * len * 0.9, 0.06, pumpBus, { attack: 0.004, filter: { type: 'lowpass', freq: 380 + S * 300 + I * 300, q: 3 } });
      osc('sine', f, f, t, spb * len * 0.95, 0.12, pumpBus, { attack: 0.004 });
    }

    // chord stabs on the off-beats, a little wider left/right
    if (!intro && (i === 2 || i === 6 || i === 10 || i === 14)) {
      chord.forEach((n, k) => osc('square', midi(n + 12), midi(n + 12), t, spb * 0.8, menu ? 0.008 : 0.01, k % 2 ? panR : panL, { attack: 0.003, filter: { type: 'lowpass', freq: 1500 + S * 1500, q: 1 } }));
    }
    // soft pad holds the chord under it all
    if (i === 0) chord.slice(0, 3).forEach((n) => osc('triangle', midi(n), midi(n), t, spb * 15, 0.016, pumpBus, { attack: 0.3 }));

    // the hook: always on the home screen; in a run it plays every other 8 bars so it never nags,
    // and stays on once you are flat out or the Hunter is right behind you
    const hookOn = menu || (!intro && (this.loops % 2 === 0 || S > 0.7 || I > 0.7));
    if (hookOn) {
      for (const [st, n, len] of HOOK[bar]) if (st === i) pan(midi(n + key), t, spb * Math.max(2.2, len * 1.1), menu ? 0.06 : 0.07, musicBus);
    } else if (!intro && (i === 0 || i === 8)) { // between hooks: a sparse counter-line one octave down
      const n = chord[i === 0 ? 2 : 3] + 12; pan(midi(n), t, spb * 3, 0.04, musicBus);
    }
    // alarm stab when the Hunter is very close
    if (I > 0.75 && i % 8 === 0) osc('square', midi(81 + key), midi(80 + key), t, spb * 2, 0.018, musicBus, { filter: { type: 'lowpass', freq: 2400 } });
  },
};

// ---------------------------------------------------------------- ambience
// Continuous outdoor sound that follows the sky: wind, rain, the city's low rumble,
// plus occasional distant car horns at night and birds at dawn.
export const Ambience = {
  nodes: null, want: { wind: 0.4, rain: 0, city: 0.5, birds: 0, horns: 0.5 }, nextEvent: 0,
  start() {
    if (!ac || this.nodes) return;
    const buf = ac.createBuffer(2, ac.sampleRate * 3, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = c ? w : w * 0.6 + b * 2; } }
    const loop = (filterType, freq, q = 0.7) => {
      const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ac.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
      const g = ac.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(ambBus); src.start(0, Math.random() * 2);
      return { f, g };
    };
    const wind = loop('lowpass', 420), rain = loop('highpass', 1200), patter = loop('bandpass', 3400, 1.4), city = loop('lowpass', 160);
    const rush = loop('bandpass', 700, 0.9); // air rushing past your ears; louder and brighter as you speed up
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.13; lg.gain.value = 260; lfo.connect(lg).connect(wind.f.frequency); lfo.start();
    this.nodes = { wind, rain, patter, city, rush };
    this.apply();
  },
  set(w) { Object.assign(this.want, w); this.apply(); },
  rushLevel: 0,
  setRush(v) { // 0 = level start speed, 1 = top speed
    v = Math.max(0, Math.min(1, v));
    if (Math.abs(v - this.rushLevel) < 0.02 && v !== 0) return;
    this.rushLevel = v;
    if (!this.nodes) return;
    const T = ac.currentTime, n = this.nodes.rush;
    n.g.gain.setTargetAtTime(0.012 + 0.07 * v, T, 0.4);
    n.f.frequency.setTargetAtTime(700 + 2200 * v, T, 0.4);
  },
  apply() {
    if (!this.nodes) return;
    const T = ac.currentTime, n = this.nodes, w = this.want;
    n.wind.g.gain.setTargetAtTime(0.05 * w.wind, T, 0.6);
    n.rain.g.gain.setTargetAtTime(0.07 * w.rain, T, 0.6);
    n.patter.g.gain.setTargetAtTime(0.03 * w.rain, T, 0.6);
    n.city.g.gain.setTargetAtTime(0.09 * w.city, T, 0.6);
  },
  tick() { // occasional one-off sounds
    if (!this.nodes || !settings.sfx) return;
    const T = ac.currentTime;
    if (T < this.nextEvent) return;
    this.nextEvent = T + 2 + Math.random() * 5;
    const w = this.want;
    if (w.birds > 0.2 && Math.random() < w.birds) { // a little bird phrase
      const base = rnd(2600, 3600), n = 2 + (Math.random() * 4 | 0);
      for (let i = 0; i < n; i++) osc('sine', base * rnd(0.9, 1.1), base * rnd(1.15, 1.4), T + i * 0.11, 0.07, 0.025 * w.birds, ambBus);
    } else if (w.horns > 0.2 && Math.random() < 0.35 * w.horns) { // a car horn far below in the street
      const f = rnd(300, 420), d = rnd(0.18, 0.45);
      osc('square', f, f, T, d, 0.012, ambBus, { filter: { type: 'lowpass', freq: 900 } });
      osc('square', f * 1.26, f * 1.26, T, d, 0.009, ambBus, { filter: { type: 'lowpass', freq: 900 } });
    }
  },
};

// ---------------------------------------------------------------- voices
// The Hunter speaks his taunts in a low voice. Tips come from your getaway driver.
export const Voice = {
  voices: [], primed: false, queue: [], speaking: false,
  load() {
    if (!('speechSynthesis' in window)) return;
    this.voices = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
  },
  prime() {
    if (this.primed || !('speechSynthesis' in window)) return;
    this.primed = true;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { /* ignore */ }
    this.load();
    speechSynthesis.onvoiceschanged = () => this.load();
  },
  pick(who) {
    const want = who === 'hunter'
      ? [/daniel/i, /rishi/i, /google uk english male/i, /arthur/i, /fred/i, /alex/i, /male/i]
      : [/samantha/i, /veena/i, /karen/i, /google us english/i, /moira/i, /tessa/i, /female/i];
    for (const re of want) { const v = this.voices.find((x) => re.test(x.name)); if (v) return v; }
    return this.voices[0] || null;
  },
  say(text, who = 'hunter') {
    if (!settings.voice || !text || !('speechSynthesis' in window)) return;
    if (this.queue.length > 1) this.queue.shift(); // never fall far behind the action
    this.queue.push({ text, who });
    if (!this.speaking) this.next();
  },
  next() {
    const item = this.queue.shift();
    if (!item) { this.speaking = false; Music.duck(false); return; }
    this.speaking = true; Music.duck(true);
    const u = new SpeechSynthesisUtterance(item.text);
    const v = this.pick(item.who); if (v) u.voice = v;
    u.pitch = item.who === 'hunter' ? 0.55 : 1.15;
    u.rate = item.who === 'hunter' ? 0.98 : 1.08;
    u.volume = 1;
    u.onend = u.onerror = () => setTimeout(() => this.next(), 120);
    Sfx.radio();
    speechSynthesis.speak(u);
  },
  stop() {
    this.queue = []; this.speaking = false;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    Music.duck(false);
  },
};

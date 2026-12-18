// Rooftop Getaway — game engine (plain canvas, no libraries).
import { Sfx, Music, Voice, Ambience, settings, setSetting, unlock } from './audio.js';
import { POSES } from './figure.js';
import { Rig, drawRig, drawJoints, cloneL, handWorld } from './rig.js';
import { THEMES, worldOf, obstacleActive, laserPhase, smashLook, drawSky, drawGaps, drawBuildingDepth, drawBuilding, drawObstacle, drawLoot, drawHelicopter, drawWeather, drawForeground, drawVignette, atmosphere, timeOfDay, drawLightGrade } from './world.js';
import { retrieveChunks, sectionById } from '../shared/library.js';
import { retrieveTips, situationsFrom } from '../shared/tips.js';
import { repairChunk, maxGap, PHYS, OBSTACLE_TYPES } from '../shared/validate.js';

// ---------------------------------------------------------------- setup
// Logical resolution: 540 high; the width grows with wide phone screens (up to 1280) so there are no black bars.
let W = 960; const H = 540;
const RX = 300;           // runner's x on screen
const ROOF_MIN = 300, ROOF_MAX = 450;
const HUNTER_START = 200, HUNTER_MAX = 240;

const LEVELS = [
  { name: 'Old City Bazaar', tag: 'Sunset over domes, washing lines and kites', speed: 340, chunks: 4, sky: ['#120c2e', '#3b2466'], far: '#231a4a', near: '#1a1338', win: '#ffd36e' },
  { name: 'Glass Tower District', tag: 'Night among glass skyscrapers and helipads', speed: 390, chunks: 5, sky: ['#071226', '#1f3d6b'], far: '#142846', near: '#0f1d36', win: '#9fe8ff' },
  { name: 'Storm Harbour', tag: 'Rain on stacked containers above the sea', speed: 440, chunks: 6, sky: ['#14081c', '#6a2147'], far: '#2b1030', near: '#1d0b22', win: '#ff9fc4' },
];
const COLORS = { p1: '#8be9ff', p2: '#ffa94d', hunter: '#ff3b5c', sodium: '#ffb547', cash: '#5be3a1', ink: '#130e2e' };
const FONT = '"Barlow Semi Condensed", system-ui, sans-serif';
const DISPLAY = '"Big Shoulders Stencil Display", "Barlow Semi Condensed", Impact, sans-serif';
// Running speed grows as you get closer to the helicopter: +30% by the end of each level.
const SPEED_RAMP = 0.3;
const RAMP_SECONDS = 70; // reach top speed after this long even if you keep falling back
const rampTop = (lvl) => Math.round(lvl.speed * (1 + SPEED_RAMP));
const FLIP_T = 0.42, ROLL_T = 0.36, CLIMB_T = 0.36, TRICK_POINTS = [0, 25, 75];
// Dash: lasts a full second and refills on its own (one charge every DASH_REFILL seconds), so it never
// stops working. A clean streak of 3 still gives a bonus charge straight away.
const DASH_T = 1.0, DASH_MULT = 1.5, BRAKE_MULT = 0.55, MAX_CHARGES = 3, STREAK_FOR_CHARGE = 3, DASH_REFILL = 5;
// Not in the MVP (MVP doc section 7): kept in the code, switched off until the game is live.
const FEATURES = { duo: false, smoke: false, zip: true };
const COMBO_T = 3.2, ZIP_HANG = 78, ZIP_MULT = 1.7;
const AI_CLIENT_TIMEOUT_MS = 5500; // server gives Claude 4 s; this adds room for the network
const BASE_HUNTER_SPEED = [3, 5, 7];
// Hunter speed 1-10 (chosen by the AI) -> how hard the Hunter presses in the simulation.
const aggressionOf = (speed) => 0.1 + (clamp(speed, 1, 10) - 1) * 0.09;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let renderScale = 1, cssScale = 1;

// Phone notches: keep the canvas inside the safe area (read from CSS env() via a hidden probe).
const safeProbe = Object.assign(document.createElement('div'), { style: 'position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)' });
document.body.appendChild(safeProbe);
function resize() {
  const cs = getComputedStyle(safeProbe), inset = 2 * Math.max(parseFloat(cs.paddingLeft) || 0, parseFloat(cs.paddingRight) || 0);
  const availW = Math.max(1, innerWidth - inset);
  W = Math.round(Math.max(960, Math.min(1280, H * availW / Math.max(1, innerHeight))));
  cssScale = Math.min(availW / W, innerHeight / H);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.width = `${Math.round(W * cssScale)}px`;
  canvas.style.height = `${Math.round(H * cssScale)}px`;
  canvas.width = Math.round(W * cssScale * dpr);
  canvas.height = Math.round(H * cssScale * dpr);
  renderScale = cssScale * dpr;
}
addEventListener('resize', resize);
resize();

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- sound
// Effects are silent during the home-screen demo chase.
const play = (name, ...args) => { if (!G.demo) Sfx[name]?.(...args); };

// Pre-written radio lines for live reactions (reviewed like the tips: short and family-friendly).
const LINES = {
  counter: ['Oof! Lucky kick.', 'Cheap shot, thief!', 'You will pay for that.'],
  hit: ['Got you stumbling.', 'Clumsy. I am right behind you.', 'That one hurt, thief.'],
  dash: ['Run all you like.', 'Fast feet. Not fast enough.'],
  smash: ['Breaking things will not save you.', 'Throwing junk at me? Cute.', 'You owe that shop a new door.'],
  close: ['Almost had you.', 'So close. Next time.'],
  fall: ['Watch your step.', 'Gravity is on my side.'],
  streak: ['Nice rhythm, keep it going!', 'Clean run, you are flying!', 'Beautiful. Keep moving!'],
  perfect: ['Perfect timing!', 'Textbook!'],
  charge: ['Dash is ready!', 'You earned a dash, use it!'],
};
let lastLine = 0;
const HINTS = {}; // one-time tips, once per visit
function radioLine(kind, who) {
  if (G.demo || Voice.speaking || G.time - lastLine < 5) return;
  lastLine = G.time;
  const list = LINES[kind];
  Voice.say(list[Math.floor(Math.random() * list.length)], who);
}

const $ = (id) => document.getElementById(id);
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (a, b, c) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---------------------------------------------------------------- course
function makeBirds(b) {
  const r = mulberry32(b.seed * 13 + 3), out = [];
  const n = r() < 0.55 ? 1 + ((r() * 3) | 0) : 0;
  for (let i = 0; i < n; i++) {
    const x = b.x + 60 + r() * (b.w - 120);
    if (b.obs.some((o) => Math.abs(o.x - x) < 70)) continue;
    out.push({ x, y: b.top - 7, fly: false, vx: 0, vy: 0, t: r() * 10, dir: r() < 0.5 ? -1 : 1 });
  }
  return out;
}

// A zipline across a gap that drops (or stays level): jump near the edge and you grab it.
function maybeZip(a, b) {
  const gap = b.x - (a.x + a.w);
  if (gap < 100 || b.top < a.top - 2 || mulberry32(a.seed * 31 + 7)() > 0.5) return;
  const x0 = a.x + a.w - 34, x1 = b.x + 90;
  if (a.obs.some((o) => o.x + o.w > x0 - 160)) return;   // clear run-up
  if (b.obs.some((o) => o.x < x1 + 130)) return;          // clear landing
  a.zip = { x0, y0: a.top - 118, x1, y1: b.top - 92, topA: a.top, topB: b.top, used: false,
    coins: [0.3, 0.55, 0.8].map((u, i) => ({ u, taken: false, id: a.seed * 10 + i })) };
}

class Course {
  constructor(speed) {
    this.speed = speed;
    this.baseSpeed = speed; // speed at the start of the level; this.speed ramps up from here
    this.buildings = [];
    this.chunks = [];
    this.endX = 0;
    this.y = 410;
    this.uid = 1;
    this.finished = false;
    this.escapeX = null;
  }

  addChunk(chunk, meta = {}) {
    const startX = this.endX;
    for (const b of chunk.buildings) {
      const top = this.y;
      const bd = { x: this.endX, w: b.w, top, obs: [], items: [], seed: this.uid++ };
      for (const [type, at] of b.obs || []) {
        const t = OBSTACLE_TYPES[type];
        const ox = bd.x + at;
        if (t.kind === 'slide') bd.obs.push({ id: this.uid++, type, x: ox, w: t.w, y1: top - t.top, y2: top - t.clear });
        else bd.obs.push({ id: this.uid++, type, x: ox, w: t.w, y1: top - t.h, y2: top });
      }
      for (const [at, high] of b.loot || []) bd.items.push({ id: this.uid++, type: 'loot', x: bd.x + at, y: top - (high ? 125 : 30) });
      if (FEATURES.smoke && b.smoke != null) bd.items.push({ id: this.uid++, type: 'smoke', x: bd.x + b.smoke, y: top - 30 });
      this.buildings.push(bd);
      bd.birds = makeBirds(bd);
      const prev = this.buildings[this.buildings.length - 2];
      if (FEATURES.zip && prev && !prev.zip) maybeZip(prev, bd);

      // next roof height, kept on screen; the gap is re-checked against the real rise
      let ny = top - b.rise;
      if (ny < ROOF_MIN || ny > ROOF_MAX) ny = top + b.rise;
      ny = clamp(ny, ROOF_MIN, ROOF_MAX);
      const rise = top - ny;
      let gap = b.gap;
      if (rise > 0) gap = Math.max(60, gap);
      gap = Math.min(gap, maxGap(this.speed, rise));
      this.endX = bd.x + b.w + gap;
      this.y = ny;
    }
    this.chunks.push({ startX, endX: this.endX, ...meta });
  }

  addFinale() {
    const bd = { x: this.endX, w: 1400, top: this.y, obs: [], items: [], seed: this.uid++, finale: true };
    this.buildings.push(bd);
    this.escapeX = bd.x + 560;
    this.endX = bd.x + bd.w;
    this.finished = true;
  }

  roofAt(x) {
    for (const b of this.buildings) if (x >= b.x && x <= b.x + b.w) return b;
    return null;
  }

  chunkIndexAt(x) {
    let idx = 0;
    this.chunks.forEach((c, i) => { if (x >= c.startX) idx = i; });
    return idx;
  }
}

// ---------------------------------------------------------------- game state
// Local testing only: ?bot on localhost lets the demo autopilot play real levels.
const TEST_BOT = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('bot');
if (TEST_BOT) window.__rg = { get G() { return G; } };
const G = {
  screen: 'menu', mode: 'solo', levelIdx: 0, score: 0, levelStartScore: 0, lives: 3,
  course: null, runners: [], strategy: { aggression: 0.28, focus: 'mixed', hunterSpeed: 3 },
  aiSource: '…', queue: [], pending: false, nextReq: 1, chunksAdded: 0, token: 0,
  stats: null, brain: [], toast: null, flash: 0, time: 0, levelTime: 0, lastTaunt: '', lastMemory: '', lastTip: '', tipBanner: null,
  skylines: null, combo: { n: 0, mult: 1, t: 0, best: 1 }, bullet: 0, bulletSlow: 1, cine: 0, slow: 1, counter: null, usedIds: [], demo: false, camRX: 300, fx: [], floats: [], shake: 0, countT: 0,
  sessionHistory: [], // this session only: history is not saved between sessions (MVP doc section 7)
};

function newStats() {
  return { hits: { crate: 0, barrier: 0, sign: 0, gap: 0 }, recent: { crate: 0, barrier: 0, sign: 0, gap: 0 }, jumps: 0, leadSum: 0, leadN: 0, slides: 0, dashes: 0, brakes: 0, cleanClears: 0, bestStreak: 0, perfects: 0, closeCalls: 0, tricks: 0, rolls: 0, style: 0, zips: 0, heroLeaps: 0, counters: 0, loot: 0, lootMissed: 0, catches: 0 };
}

function newRunner(i, color, lives) {
  return {
    i, color, x: 80, y: 410, vy: 0, onGround: true, coyote: 0, jumpBuf: 0, slideT: 0, slideQueued: false,
    stumbleT: 0, invulnT: 0, freezeT: 0, hunterDist: HUNTER_START, lives, alive: true, finished: false,
    hit: new Set(), taken: new Set(), passed: new Set(), loot: 0, phase: 0, wallT: 0,
    dashT: 0, brakeT: 0, brakeHeld: false, charges: 2, refill: 0, streak: 0, trail: [], perfectId: null, inDanger: false,
    rig: new Rig(), hrig: new Rig(), hPrevY: null, hVy: 0, hAirT: 0, path: [], jumpKind: 'jump', airT: 0, airPhase: 0,
    flipT: -1, flips: 0, rollT: 0, landT: 0, climb: null, demoFlip: false,
    zip: null, lastRoof: null, hero: false, heroArm: false, kickT: 0, knockV: 0, hStunT: 0,
  };
}

// ---------------------------------------------------------------- AI hunter (client side)
function statSummary() {
  const s = G.stats;
  const out = {
    hits: { ...s.hits }, recentHits: { ...s.recent }, jumps: s.jumps,
    avgJumpLead: s.leadN ? Math.round(s.leadSum / s.leadN) : null,
    slides: s.slides, loot: s.loot, lootMissed: s.lootMissed, catches: s.catches,
    livesLeft: Math.min(...G.runners.map((r) => r.lives)),
  };
  s.recent = { crate: 0, barrier: 0, sign: 0, gap: 0 };
  return out;
}

// Rule-based fallback on the device, used if the server cannot be reached at all.
function localItem(reason, stats) {
  const lvl = LEVELS[G.levelIdx];
  const s = G.stats;
  const w = { jump: s.hits.crate + s.hits.barrier, slide: s.hits.sign, gap: s.hits.gap };
  const top = Object.entries(w).sort((a, b) => b[1] - a[1])[0];
  const focus = top[1] > 0 ? top[0] : 'mixed';
  const options = retrieveChunks({ focus, difficulty: G.levelIdx + 1, k: 2, exclude: G.usedIds.slice(-2) });
  const c = options[0] || retrieveChunks({ focus: 'mixed', difficulty: 1, k: 1 })[0];
  const tip = retrieveTips(situationsFrom(stats || { hits: s.hits, catches: s.catches, livesLeft: G.lives }, 'unknown'), 1)[0];
  return { chunk: repairChunk(c, rampTop(lvl)).chunk, source: 'local', reason, id: c.id, focus, tip: tip?.text || '' };
}

// Component map steps 3-4: send this section's stats to /api/hunter while the player runs the
// current one, so the game never waits. Steps 11-12: apply the reply and show taunt + tip.
async function requestChunk() {
  const lvl = LEVELS[G.levelIdx];
  if (G.pending || G.nextReq > lvl.chunks) return null;
  G.pending = true;
  const idx = G.nextReq++;
  const token = G.token;
  const stats = statSummary();
  const payload = { level: G.levelIdx + 1, sectionIndex: idx, recentIds: G.usedIds.slice(-3), stats, history: G.sessionHistory.slice(-5) };
  let data = null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_CLIENT_TIMEOUT_MS);
  try {
    const res = await fetch('/api/hunter', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    data = { source: 'local', note: `AI route unreachable (${err.name === 'AbortError' ? 'timeout' : err.message})` };
  } finally {
    clearTimeout(timer);
  }
  if (token !== G.token) return null; // level changed while we waited
  G.pending = false;

  // The game only trusts a section ID that exists in its own approved library.
  const section = data.sectionId ? sectionById(data.sectionId) : null;
  let item;
  if (section) {
    item = { chunk: repairChunk(section, rampTop(lvl)).chunk, source: data.source, id: section.id, focus: data.focusSkill, tip: data.tip };
  } else {
    item = localItem(data.note || `unknown section "${data.sectionId}"`, stats);
    data = { ...data, source: 'local', focusSkill: item.focus, tip: item.tip };
  }
  G.usedIds.push(item.id);
  G.queue.push(item);
  const hs = Number.isFinite(Number(data.hunterSpeed)) ? clamp(Math.round(Number(data.hunterSpeed)), 1, 10) : BASE_HUNTER_SPEED[G.levelIdx];
  G.strategy = { hunterSpeed: hs, aggression: aggressionOf(hs), focus: data.focusSkill || item.focus || 'mixed' };
  G.aiSource = data.source === 'claude' ? 'Claude' : 'Offline brain';
  G.lastTaunt = data.taunt || 'Keep running. I am right behind you.';
  G.lastTip = data.tip || item.tip || '';
  G.lastMemory = data.memoryNote || '';
  G.brain.unshift({
    idx, source: data.source, model: data.model, reasoning: data.reasoning || '', ms: data.ms,
    sectionId: item.id, retrieved: data.retrieved || { sections: [item.id], tips: [] },
    focus: G.strategy.focus, hunterSpeed: hs, taunt: G.lastTaunt, tip: G.lastTip,
    situations: data.profile?.situations || [], errors: data.validator?.errors || [], note: data.note,
  });
  G.brain = G.brain.slice(0, 8);
  if (G.screen === 'play') {
    showToast(`📻 ${G.lastTaunt}`, 4.5);
    Voice.say(G.lastTaunt, 'hunter');
    if (G.lastTip && G.lastTip !== G.spokenTip) { G.spokenTip = G.lastTip; Voice.say(G.lastTip, 'driver'); }
    if (G.lastTip) G.tipBanner = { text: G.lastTip, t: 7 };
  }
  return data;
}

// Home-screen attract mode: an endless chase played by an autopilot. No AI calls, no scoring.
let chosenLevel = 0; // the level picked on the home screen; the menu backdrop shows its world
function startDemo() {
  G.demo = true; G.mode = 'solo'; G.levelIdx = chosenLevel; G.token++;
  G.stats = newStats(); G.queue = []; G.usedIds = []; G.chunksAdded = 0; G.fx = []; G.floats = [];
  G.strategy = { hunterSpeed: 4, aggression: aggressionOf(4), focus: 'mixed' };
  G.course = new Course(LEVELS[0].speed);
  G.course.addChunk(repairChunk(retrieveChunks({ focus: 'intro', k: 1 })[0], LEVELS[0].speed).chunk, { index: 0 });
  G.runners = [newRunner(0, COLORS.p1, 99)];
  G.runners[0].y = G.course.roofAt(G.runners[0].x).top;
  G.runners[0].hunterDist = 110;
  G.fin = null; G.slow = 1; G.bullet = 0; G.cine = 0; G.counter = null;
  G.camRX = 500; // runs through the gap between the title column and the level board
}

function autopilot(r) {
  if (!r.onGround) {
    // show off: flip on most normal jumps
    if (!r.demoFlip && r.vy > -500 && r.vy < 0 && !r.climb && r.jumpKind !== 'vault') { r.demoFlip = true; if (Math.random() < 0.6) act(0, 'jump'); }
    return;
  }
  const C = G.course, roof = C.roofAt(r.x);
  if (!roof) return;
  for (const o of roof.obs) {
    const d = o.x - r.x;
    if (d > 0 && d < 95) { act(0, o.type === 'sign' ? 'slide' : 'jump'); return; }
  }
  const next = C.buildings[C.buildings.indexOf(roof) + 1];
  const edge = roof.x + roof.w - r.x;
  if (next && edge > 0 && edge < 30 && (next.x > roof.x + roof.w + 4 || next.top < roof.top - 4)) act(0, 'jump');
  else if (r.charges > 0 && r.hunterDist < 110 && r.dashT <= 0) act(0, 'dash');
}

function ensureCourse() {
  const C = G.course, lvl = LEVELS[G.levelIdx];
  const lead = Math.max(...G.runners.map((r) => r.x));
  if (G.demo) {
    while (C.endX - lead < 2600) {
      const pool = retrieveChunks({ focus: ['jump', 'slide', 'gap', 'mixed'][C.chunks.length % 4], difficulty: 2, k: 2 });
      C.addChunk(repairChunk(pool[C.chunks.length % pool.length], C.speed).chunk, { index: C.chunks.length });
    }
    C.buildings = C.buildings.filter((b) => b.x + b.w > lead - 1500);
    return;
  }
  while (!C.finished && C.endX - lead < 2600) {
    if (G.chunksAdded < lvl.chunks) {
      let item = G.queue.shift();
      if (!item) { item = localItem('AI section not ready in time'); G.usedIds.push(item.id); }
      C.addChunk(item.chunk, { index: G.chunksAdded + 1, source: item.source });
      G.chunksAdded++;
      requestChunk();
    } else {
      C.addFinale();
    }
  }
}

// ---------------------------------------------------------------- flow
function startGame(mode, levelIdx) {
  G.demo = false;
  G.camRX = RX;
  G.mode = mode;
  G.score = 0;
  G.lives = 3;
  startLevel(levelIdx);
}

function startLevel(i) {
  const lvl = LEVELS[i];
  G.levelIdx = i;
  G.token++;
  G.pending = false;
  G.queue = [];
  G.nextReq = 1;
  G.chunksAdded = 0;
  G.usedIds = [];
  G.stats = newStats();
  G.brain = [];
  G.levelTime = 0;
  G.speedStep = 0;
  Ambience.setRush(0);
  G.toast = null;
  G.levelStartScore = G.score;
  G.demo = false; G.camRX = RX; G.fx = []; G.floats = []; G.shake = 0;
  G.combo = { n: 0, mult: 1, t: 0, best: 1 }; G.bullet = 0; G.cine = 0; G.slow = 1; G.counter = null; G.counterReady = 4; G.lastHero = -99;
  G.strategy = { hunterSpeed: BASE_HUNTER_SPEED[i], aggression: aggressionOf(BASE_HUNTER_SPEED[i]), focus: 'mixed' };
  G.tipBanner = null;
  G.course = new Course(lvl.speed);
  G.course.addChunk(repairChunk(retrieveChunks({ focus: 'intro', k: 1 })[0], lvl.speed).chunk, { index: 0, source: 'library' });
  G.runners = G.mode === 'solo'
    ? [newRunner(0, COLORS.p1, G.lives)]
    : [newRunner(0, COLORS.p1, 3), newRunner(1, COLORS.p2, 3)];
  if (G.mode === 'duo') G.runners[1].x = 60;
  for (const r of G.runners) r.y = G.course.roofAt(r.x).top;
  G.fin = null; G.slow = 1;

  G.screen = 'intro';
  hideAll();
  $('introKicker').textContent = G.mode === 'duo' ? `2-player race, level ${i + 1}` : `Level ${i + 1} of 3`;
  $('introTitle').textContent = lvl.name;
  $('introWorld').textContent = lvl.tag;
  document.body.dataset.world = ['bazaar', 'glass', 'harbour'][i] || 'bazaar';
  $('introTaunt').textContent = 'The Hunter is studying how you run…';
  $('introMemory').textContent = '';
  $('introTip').textContent = '';
  $('introSource').textContent = 'thinking';
  $('introSource').className = 'badge';
  const btn = $('startBtn');
  btn.disabled = true;
  show('intro');
  const token = G.token;
  const enable = () => { if (token === G.token) btn.disabled = false; };
  setTimeout(enable, 4000);
  requestChunk().then(() => {
    if (token !== G.token) return;
    $('introTaunt').textContent = `“${G.lastTaunt}”`;
    $('introMemory').textContent = G.lastMemory;
    $('introTip').textContent = G.lastTip ? `💡 Tip: ${G.lastTip}` : '';
    if (G.screen === 'intro') Voice.say(G.lastTaunt, 'hunter');
    $('introSource').textContent = G.aiSource === 'Claude' ? 'Claude' : 'Offline rules';
    $('introSource').className = G.aiSource === 'Claude' ? 'badge' : 'badge off';
    enable();
  });
}

function beginPlay() {
  hideAll();
  unlock();
  G.tut = G.mode === 'solo' && G.levelIdx === 0 && !localStorage.getItem('rg_tut_done') ? { done: new Set(), active: null, n: 0 } : null;
  G.screen = 'countdown';
  G.countT = 3;
  Music.play('level', G.levelIdx);
  play('count', false);
  $('pauseBtn').classList.remove('hidden');
}

function pause() {
  if (G.screen !== 'play') return;
  G.screen = 'paused';
  Music.pause(true); Voice.stop();
  renderBrainLog();
  show('pause');
}

function resume() {
  hide('pause');
  Music.pause(false);
  G.screen = 'play';
}

function saveHistory(result) {
  const s = G.stats;
  G.sessionHistory.push({ level: G.levelIdx + 1, result, hits: { ...s.hits }, catches: s.catches });
  G.sessionHistory = G.sessionHistory.slice(-5);
}

function countUp(el, to, ms = 900) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function finishSolo(escaped) {
  const r = G.runners[0];
  G.screen = 'result';
  $('pauseBtn').classList.add('hidden');
  const lvl = LEVELS[G.levelIdx];
  const runScore = Math.floor(G.score - G.levelStartScore);
  const style = Math.floor(G.stats.style);
  const rows = [['Distance and cash this level', runScore - style], ['Style (tricks, combos, counters)', style]];
  if (escaped) {
    const timeBonus = Math.max(0, Math.round(600 - G.levelTime * 6));
    const lifeBonus = r.lives * 100;
    G.score += 500 + timeBonus + lifeBonus;
    G.lives = r.lives;
    const unlocked = store.get('rg_unlocked', 0);
    if (G.levelIdx + 1 > unlocked) store.set('rg_unlocked', Math.min(2, G.levelIdx + 1));
    rows.push(['Escape bonus', 500], [`Time bonus (${G.levelTime.toFixed(1)} s)`, timeBonus], [`Lives left (${r.lives} × 100)`, lifeBonus]);
  }
  if (G.levelStartScore > 0) rows.unshift(['Carried from earlier levels', Math.floor(G.levelStartScore)]);
  rows.push(['Cash bags grabbed', `${r.loot}`], ['Longest clean streak', `${G.stats.bestStreak}`], ['Perfect timings', `${G.stats.perfects}`], ['Close calls survived', `${G.stats.closeCalls}`], ['Best combo', `x${G.combo.best}`]);
  const total = Math.floor(G.score);
  const best = store.get('rg_best', 0);
  const isBest = total > best;
  if (isBest) store.set('rg_best', total);
  const bests = store.get('rg_best_levels', {});
  const levelTotal = Math.floor(G.score - G.levelStartScore);
  if (escaped && levelTotal > (bests[G.levelIdx] || 0)) { bests[G.levelIdx] = levelTotal; store.set('rg_best_levels', bests); }
  saveHistory(escaped ? 'escaped' : 'caught');

  const last = G.levelIdx === LEVELS.length - 1;
  $('resultKicker').textContent = escaped ? (last ? 'All 3 levels cleared' : `Level ${G.levelIdx + 1} cleared`) : `Caught on ${lvl.name}`;
  $('resultTitle').textContent = escaped ? (last ? 'You got away with it' : 'Escaped') : 'Game over';
  $('resultBody').innerHTML = `<div class="total" id="totalScore">0</div>
    ${isBest ? '<p class="newbest">New best score</p>' : `<p class="memory">Best ${Math.max(best, total)}</p>`}
    <dl class="tally">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${typeof v === 'number' ? `+${v}` : v}</dd>`).join('')}</dl>`;
  countUp($('totalScore'), total);
  Music.play('menu');
  if (!escaped) play('lose');
  const btns = [];
  if (escaped && !last) btns.push(['Next level', 'go', () => startLevel(G.levelIdx + 1)]);
  if (!escaped) btns.push(['Try again', 'go', () => { G.score = G.levelStartScore; G.lives = 3; startLevel(G.levelIdx); }]);
  if (escaped && last) btns.push(['Play again', 'go', () => startGame('solo', 0)]);
  btns.push(['Main menu', '', toMenu]);
  setButtons(btns);
  show('result');
}

function finishDuo(winner) {
  G.screen = 'result';
  $('pauseBtn').classList.add('hidden');
  const [a, b] = G.runners;
  const w = winner || (a.x === b.x ? null : a.x > b.x ? a : b);
  $('resultKicker').textContent = '2-player race';
  $('resultTitle').textContent = w ? `Player ${w.i + 1} wins!` : 'Draw!';
  $('resultBody').innerHTML = `${winner ? `P${winner.i + 1} reached the helicopter first.` : 'Both thieves were caught. The one who got further wins.'}<br>
    P1: ${Math.round(a.x / 40)} m · 💰${a.loot} · ♥${Math.max(0, a.lives)}<br>
    P2: ${Math.round(b.x / 40)} m · 💰${b.loot} · ♥${Math.max(0, b.lives)}`;
  saveHistory(winner ? 'escaped' : 'caught');
  setButtons([['Rematch', 'go', () => startLevel(G.levelIdx)], ['Main menu', '', toMenu]]);
  show('result');
}

function toMenu() {
  G.token++;
  G.screen = 'menu';
  Voice.stop();
  Music.play('menu');
  Ambience.setRush(0);
  startDemo();
  hideAll();
  $('pauseBtn').classList.add('hidden');
  refreshMenu();
  show('menu');
}

// ---------------------------------------------------------------- effects
// Dash smash: the hurdle bursts into pieces that tumble away, the Hunter has to dodge the debris.
function smash(r, o) {
  o.broken = true; r.passed.add(o.id); r.hit.add(o.id);
  const L = smashLook(G.levelIdx, o.type), cx = o.x + o.w / 2, cy = (o.y1 + o.y2) / 2;
  for (let i = 0; i < 16; i++) {
    if (G.fx.length > 300) G.fx.shift();
    G.fx.push({ x: cx + (Math.random() - 0.5) * o.w, y: cy + (Math.random() - 0.5) * (o.y2 - o.y1), vx: 120 + Math.random() * 380, vy: -160 - Math.random() * 320,
      life: 0.9 + Math.random() * 0.5, max: 1.4, color: L.cols[i % L.cols.length], size: L.size * (0.5 + Math.random() * 0.7), shard: true, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 18, floor: o.y2 });
  }
  if (L.puff) for (let i = 0; i < 18; i++) G.fx.push({ x: cx, y: cy, vx: (Math.random() - 0.2) * 260, vy: -60 - Math.random() * 160, life: 1 + Math.random() * 0.6, max: 1.6, color: L.cols[i % L.cols.length] + '99', size: 10, puff: true });
  if (L.mat === 'clay') burst(cx, cy, '#8fd3ffcc', 14, 200, 220, 2.5); // water from the pots
  if (L.mat === 'glass') burst(cx, cy, '#ffffffee', 20, 320, 240, 1.8);
  shake(9); G.hitstop = 0.06; play('smash', L.mat);
  if (G.demo) return;
  G.stats.cleanClears++; addStyle(r, 40, 'Smash');
  r.hunterDist = Math.min(HUNTER_MAX, r.hunterDist + 18);     // debris in his path
  floatText(cx, o.y1 - 30, L.label, '#ffd36e', true); radioLine('smash', 'hunter');
  if (!G.smashTold) { G.smashTold = true; showToast('Debris slows the Hunter down', 1.6); }
  bumpStreak(r);
  if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(25);
}

function burst(x, y, color, n = 10, spread = 220, up = 160, size = 3) {
  if (G.fx.length > 260) G.fx.splice(0, n);
  for (let i = 0; i < n; i++) G.fx.push({ x, y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up, life: 0.5 + Math.random() * 0.4, max: 0.9, color, size });
}
function floatText(x, y, text, color = '#fff', big = false) { G.floats.push({ x, y, text, color, big, life: 1.1 }); }
function shake(a) { G.shake = Math.max(G.shake, a); }
function updateFx(dt) {
  for (const p of G.fx) {
    if (p.puff) { p.vx *= 1 - 1.5 * dt; p.vy = p.vy * (1 - 1.8 * dt) - 10 * dt; p.size += 26 * dt; }
    else p.vy += 700 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.shard) { p.rot += p.vr * dt; if (p.floor != null && p.y > p.floor - 2 && p.vy > 0) { p.y = p.floor - 2; p.vy *= -0.35; p.vx *= 0.6; p.vr *= 0.5; } }
  }
  G.fx = G.fx.filter((p) => p.life > 0);
  for (const f of G.floats) { f.y -= 50 * dt; f.life -= dt; }
  G.floats = G.floats.filter((f) => f.life > 0);
  G.shake = Math.max(0, G.shake - dt * 30);
}

// ---------------------------------------------------------------- simulation
// Style combo: every move with flair adds to it; it multiplies style points up to x5.
function addStyle(r, pts, label) {
  if (G.demo || G.mode !== 'solo') return;
  const C = G.combo, before = C.mult;
  C.n++; C.t = COMBO_T; C.mult = Math.min(5, 1 + Math.floor(C.n / 4)); C.best = Math.max(C.best, C.mult);
  const gain = Math.round(pts * C.mult);
  if (gain) { G.score += gain; G.stats.style += gain; }
  C.label = gain ? `${label} +${gain}` : label; C.labelT = 1.4;
  if (C.mult > before) { floatText(r.x, r.y - 132, `Combo x${C.mult}`, COLORS.p1, true); play('comboUp', C.mult); }
}
function breakCombo(r) {
  const C = G.combo;
  if (C.n >= 4 && !G.demo) floatText(r.x, r.y - 120, 'Combo broken', '#ff8fa3');
  C.n = 0; C.mult = 1; C.t = 0;
}
function bulletTime(sec, slow) {
  if (G.demo) return;
  G.bullet = Math.max(G.bullet, sec); G.bulletSlow = slow;
  play('slowmo');
}

function resolveCounter(r) {
  G.counter = null; G.bullet = Math.min(G.bullet, 0.12);
  r.kickT = 0.4; r.knockV = 470; r.hStunT = 0.9;
  G.stats.counters++; G.counterReady = G.levelTime + 12;
  addStyle(r, 100, 'Counter');
  floatText(r.x - 30, r.y - 112, 'Counter!', COLORS.sodium, true);
  burst(r.x - r.hunterDist + 10, r.y - 42, '#ffffff', 16, 300, 180, 3);
  play('impact'); shake(10); radioLine('counter', 'hunter');
  if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(50);
}

function bumpStreak(r) {
  r.streak++; G.stats.bestStreak = Math.max(G.stats.bestStreak, r.streak);
  if (r.streak % STREAK_FOR_CHARGE === 0) {
    if (r.charges < MAX_CHARGES) { r.charges++; floatText(r.x, r.y - 96, `Streak ${r.streak}: dash +1`, COLORS.sodium, true); play('charge'); radioLine('charge', 'driver'); }
    else { floatText(r.x, r.y - 96, `Streak ${r.streak}`, COLORS.sodium, true); play('clean', r.streak); }
    return true;
  }
  return false;
}

// What kind of jump is this? Picks the parkour animation.
// Jumping a crate or barrier from running distance uses a low arc that just clears it, so the
// animation can be a real vault (hands on the obstacle) instead of a huge leap. Only used when the
// low arc clears with margin and lands back on the same roof with nothing else in the way.
function vaultArc(r, speed) {
  const C = G.course, roof = C.roofAt(r.x);
  if (!roof) return null;
  const o = roof.obs.find((q) => OBSTACLE_TYPES[q.type].kind === 'jump' && q.x - r.x > 8 && q.x - r.x < 130);
  if (!o) return null;
  const g = PHYS.G, H = o.y2 - o.y1 + 7;
  // an early tap waits for the take-off point that puts the top of the arc over the obstacle
  const ideal = o.x + o.w / 2 - speed * Math.sqrt(2 * (H + 4) / g);
  if (r.x < ideal - 2) return { wait: true, o };
  const t1 = (o.x - 12 - r.x) / speed, t2 = (o.x + o.w + 12 - r.x) / speed;
  if (t1 < 0.03) return null;
  let v = Math.max((H + g * t1 * t1 / 2) / t1, (H + g * t2 * t2 / 2) / t2, Math.sqrt(2 * g * (H + 6))) * 1.04;
  if (v >= PHYS.JUMP_V * 0.97) return null;
  const landX = r.x + speed * (2 * v / g);
  if (landX + 40 > roof.x + roof.w) return null;
  if (roof.obs.some((q) => q !== o && q.x < landX + 90 && q.x + q.w > r.x)) return null;
  return { v, o };
}

function jumpKindFor(r) {
  const C = G.course, roof = C.roofAt(r.x);
  if (!roof) return 'jump';
  for (const o of roof.obs) {
    const d = o.x - r.x;
    if (d > 0 && d < 120 && OBSTACLE_TYPES[o.type].kind === 'jump') return o.type === 'crate' ? 'vault' : 'kong';
  }
  const next = C.buildings[C.buildings.indexOf(roof) + 1];
  const edge = roof.x + roof.w - r.x;
  if (next && edge < 110 && next.x - (roof.x + roof.w) > 40) return 'long';
  return 'jump';
}

function recordJump(r) {
  G.stats.jumps++;
  const roof = G.course.roofAt(r.x);
  let lead = Infinity;
  if (roof) {
    for (const o of roof.obs) if (o.x > r.x && OBSTACLE_TYPES[o.type].kind === 'jump') { lead = Math.min(lead, o.x - r.x); }
    const next = G.course.buildings[G.course.buildings.indexOf(roof) + 1];
    if (next && next.x - (roof.x + roof.w) > 4) lead = Math.min(lead, roof.x + roof.w - r.x);
  }
  if (lead < 420) { G.stats.leadSum += lead; G.stats.leadN++; }
  r.perfectId = null;
  if (roof) for (const o of roof.obs) { const d = o.x - r.x; if (OBSTACLE_TYPES[o.type].kind === 'jump' && d > 20 && d < 70) r.perfectId = o.id; }
}

// ---------------------------------------------------------------- tutorial (first run of level 1)
// The game freezes just before each move is needed and waits for the right input:
// a lit tap zone with an arrow on phones, a key that pops up on laptops.
const TUT_STEPS = {
  jump:  { need: 'jump',  touch: 'Tap the right side to jump', keys: 'to jump over it', key: '↑', alt: 'Space' },
  slide: { need: 'slide', touch: 'Tap the left side to slide', keys: 'to slide under the sign', key: '↓', alt: 'S' },
  flip:  { need: 'jump',  touch: 'Tap again in the air to flip', keys: 'again in the air to flip', key: '↑', alt: 'Space' },
  dash:  { need: 'dash',  touch: 'Swipe right to dash away', keys: 'to dash away from the Hunter', key: '→', alt: 'D' },
};
const TUT_ORDER = ['jump', 'slide', 'flip', 'dash'];
G.inputMode = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';

function tutTrigger(r) {
  const T = G.tut; if (!T || T.active || !r || G.screen !== 'play') return;
  const C = G.course, roof = C.roofAt(r.x);
  const open = (k) => !T.done.has(k);
  if (r.onGround && roof && !r.climb && !r.zip) {
    for (const o of roof.obs) {
      const d = o.x - r.x, kind = OBSTACLE_TYPES[o.type].kind;
      if (kind === 'jump' && open('jump') && d > 60 && d < 140) return tutStart('jump', o.x + o.w / 2, o.y1);
      if (o.type === 'sign' && open('slide') && d > 50 && d < 120) return tutStart('slide', o.x + o.w / 2, o.y2);
    }
    const next = C.buildings[C.buildings.indexOf(roof) + 1], edge = roof.x + roof.w - r.x;
    if (open('jump') && next && edge > 8 && edge < 34 && (next.x > roof.x + roof.w + 30 || next.top < roof.top - 4)) return tutStart('jump', roof.x + roof.w + 10, roof.top);
    const clear = !roof.obs.some((o) => o.x - r.x > -20 && o.x - r.x < 320) && edge > 280;
    if (open('dash') && T.done.has('jump') && T.done.has('slide') && T.done.has('flip') && clear) { if (r.charges < 1) r.charges = 1; return tutStart('dash', r.x + 120, r.y - 30); }
  }
  if (open('flip') && T.done.has('jump') && !r.onGround && !r.lowJump && !r.climb && !r.zip && r.flipT < 0 && r.vy < -450
      && timeToLand(r.x, r.y, r.vy, Math.max(150, r.rig.speed)) > FLIP_T + 0.08) return tutStart('flip', r.x, r.y - 40);
}
function tutStart(step, x, y) { G.tut.active = { step, x, y, t: 0, wrong: 0 }; play('alert'); }
function tutFinish(skipped) {
  localStorage.setItem('rg_tut_done', '1');
  const r = G.runners[0];
  if (r && !skipped) { floatText(r.x + 60, r.y - 150, "You're ready. Run!", COLORS.sodium, true); play('perfect'); }
  G.tut = null;
}
// returns true when the input was used up by the tutorial (wrong move while frozen)
function tutInput(action) {
  const T = G.tut; if (!T?.active) return false;
  const st = TUT_STEPS[T.active.step];
  if (action !== st.need) {
    if (st.need === 'dash' && action === 'jump' && G.inputMode === 'touch') return true; // the touch that starts a swipe
    T.active.wrong = 0.35; play('sloppy'); return true;
  }
  T.done.add(T.active.step); T.n++; T.active = null;
  const r = G.runners[0]; floatText(r.x + 40, r.y - 120, 'Nice!', COLORS.cash, true); play('select');
  if (TUT_ORDER.every((k) => T.done.has(k))) setTimeout(() => G.tut && tutFinish(false), 600);
  return false;
}

function drawTutorial() {
  const T = G.tut; if (!T?.active) return;
  const a = T.active, st = TUT_STEPS[a.step], touch = G.inputMode === 'touch';
  const r = G.runners[0], camX = r.x - G.camRX, t = G.time;
  ctx.save();
  ctx.fillStyle = 'rgba(8,5,22,0.5)'; ctx.fillRect(0, 0, W, H);
  // ring around what you are reacting to
  const tx = a.x - camX, ty = a.y - (r.camY || 0), pr = 26 + 5 * Math.sin(t * 6);
  ctx.strokeStyle = COLORS.sodium; ctx.lineWidth = 3; ctx.setLineDash([7, 6]); ctx.lineDashOffset = -t * 30;
  ctx.beginPath(); ctx.arc(tx, ty, pr, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  const shakeX = a.wrong > 0 ? Math.sin(a.wrong * 60) * 8 : 0;
  ctx.translate(shakeX, 0);
  // step counter and skip
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0c0820dd'; roundRect(W / 2 - 110, 56, 220, 30, 15); ctx.fill();
  ctx.fillStyle = '#e9e3ff'; ctx.font = `700 14px ${FONT}`;
  ctx.fillText(`Tutorial ${T.n + 1} of ${TUT_ORDER.length}   ·   ${touch ? 'Skip ✕' : 'Esc to skip'}`, W / 2, 71);
  if (touch) {
    const right = st.need !== 'slide', x0 = right ? W * 0.33 : 0, x1 = right ? W : W * 0.33;
    ctx.fillStyle = 'rgba(139,233,255,0.12)'; ctx.fillRect(x0, 96, x1 - x0, H - 150);
    ctx.strokeStyle = 'rgba(139,233,255,0.7)'; ctx.lineWidth = 2; ctx.setLineDash([10, 8]); ctx.strokeRect(x0 + 4, 100, x1 - x0 - 8, H - 158); ctx.setLineDash([]);
    const cx = (x0 + x1) / 2 + (st.need === 'dash' ? -60 : 0), cy = H * 0.56;
    // arrow: up for jump/flip, down for slide, right for dash
    const dir = st.need === 'slide' ? [0, 1] : st.need === 'dash' ? [1, 0] : [0, -1];
    const bob = (Math.sin(t * 7) * 0.5 + 0.5) * 18;
    ctx.save(); ctx.translate(cx + dir[0] * (bob + 70) + (st.need === 'dash' ? 0 : 0), cy - 70 + dir[1] * bob + (dir[1] === 0 ? 70 : 0));
    ctx.rotate(Math.atan2(dir[1], dir[0]) + Math.PI / 2);
    ctx.fillStyle = COLORS.sodium; ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, -46); ctx.lineTo(34, -6); ctx.lineTo(13, -6); ctx.lineTo(13, 40); ctx.lineTo(-13, 40); ctx.lineTo(-13, -6); ctx.lineTo(-34, -6); ctx.closePath();
    ctx.stroke(); ctx.fill(); ctx.restore();
    // finger: taps (ripple) or swipes right
    const swipe = st.need === 'dash' ? ((t * 0.9) % 1) * 150 : 0;
    const fx = cx + swipe, fy = cy + 70, ph = (t * 1.6) % 1;
    if (st.need !== 'dash') { ctx.strokeStyle = `rgba(255,255,255,${1 - ph})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(fx, fy, 14 + ph * 30, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(fx, fy, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f0c9a8'; ctx.beginPath(); ctx.ellipse(fx + 4, fy + 22, 9, 16, -0.2, 0, Math.PI * 2); ctx.fill();
    ctx.font = `800 24px ${FONT}`; ctx.lineWidth = 5; ctx.strokeStyle = COLORS.ink; ctx.fillStyle = '#fff';
    ctx.strokeText(st.touch, W / 2, H - 70); ctx.fillText(st.touch, W / 2, H - 70);
  } else {
    // a keycap that pops up, with the alternative key beside it
    const pop = 1 + 0.07 * Math.max(0, Math.sin(t * 6)), kx = W / 2, ky = H * 0.42;
    const cap = (x, y, w, label, big) => {
      ctx.save(); ctx.translate(x, y); ctx.scale(pop, pop);
      ctx.fillStyle = '#3c3366'; roundRect(-w / 2, -32, w, 70, 12); ctx.fill();
      ctx.fillStyle = '#f6f2ff'; roundRect(-w / 2, -38, w, 64, 12); ctx.fill();
      ctx.strokeStyle = '#c9bff0'; ctx.lineWidth = 2; roundRect(-w / 2 + 5, -33, w - 10, 50, 9); ctx.stroke();
      ctx.fillStyle = COLORS.ink; ctx.font = `900 ${big ? 34 : 20}px ${FONT}`; ctx.fillText(label, 0, -8);
      ctx.restore();
    };
    cap(kx - 70, ky, 76, st.key, true);
    ctx.fillStyle = '#e9e3ff'; ctx.font = `700 18px ${FONT}`; ctx.fillText('or', kx + 4, ky - 6);
    cap(kx + 92, ky, st.alt.length > 1 ? 120 : 76, st.alt, st.alt.length === 1);
    const msg = `Press ${st.key} ${st.keys}`;
    ctx.font = `800 26px ${FONT}`; ctx.lineWidth = 5; ctx.strokeStyle = COLORS.ink; ctx.fillStyle = '#fff';
    ctx.strokeText(msg, W / 2, ky + 74); ctx.fillText(msg, W / 2, ky + 74);
  }
  ctx.restore();
}

function act(p, action) {
  if (G.screen !== 'play' && !G.demo) return;
  const r = G.runners[p];
  if (!r || !r.alive || r.finished) return;
  if (G.counter) { resolveCounter(r); return; }   // any input during the prompt = back-kick
  if (p === 0 && tutInput(action)) return;
  if (action === 'jump') {
    // tap jump again in mid-air for a flip (up to two per jump); falling fast = buffer the next jump instead
    if (!r.onGround && r.coyote <= 0 && !r.climb && !r.zip && !r.lowJump && r.flipT < 0 && r.flips < 2 && r.vy < 520) {
      r.flipT = 0; play('flip'); return;
    }
    r.jumpBuf = 0.14;
  }
  else if (action === 'dash') {
    if (r.charges <= 0 || r.dashT > 0) { if (r.charges <= 0) floatText(r.x, r.y - 80, `Dash refilling: ${Math.ceil(DASH_REFILL - r.refill)}s`, '#ffffffaa'); return; }
    r.charges--; r.dashT = DASH_T; r.brakeT = 0; G.stats.dashes++;
    play('dash'); shake(3); radioLine('dash', 'hunter'); burst(r.x - 10, r.y - 28, COLORS.p1, 12, 120, 60, 2.5);
  } else if (action === 'brake') {
    if (r.brakeT <= 0) { G.stats.brakes++; play('brake'); burst(r.x + 8, r.y - 2, '#d8d2ff', 6, 90, 40, 2); }
    r.brakeT = 0.45; r.dashT = 0;
  } else if (r.onGround) {
    if (r.slideT <= 0) { G.stats.slides++; play('slide'); }
    r.slideT = 0.62;
    const roof = G.course.roofAt(r.x);
    if (roof) for (const o of roof.obs) { const d = o.x - r.x; if (o.type === 'sign' && d > 10 && d < 60) r.perfectId = o.id; }
  }
  else { r.vy = Math.max(r.vy, 950); r.slideQueued = true; }
}

function caught(r, reason) {
  G.stats.catches++;
  if (reason === 'fell' && worldOf(G.levelIdx) === 'harbour') { burst(r.x, H - 10, '#9fd3ffee', 26, 260, 420, 3); burst(r.x, H - 10, '#ffffffcc', 12, 140, 300, 2); play('splash'); }
  if (!G.tut) r.lives--;   // mistakes during the tutorial are free
  if (G.demo) { // home-screen chase: never ends, just put the runner back on a roof ahead
    r.lives = 99; r.hunterDist = 110; r.streak = 0;
    if (reason === 'fell') {
      const b = G.course.buildings.find((x) => x.x > r.x - 20) || G.course.buildings[G.course.buildings.length - 1];
      r.x = b.x + 40; r.y = b.top; r.vy = 0; r.onGround = true; r.path = []; r.climb = null; r.flipT = -1; r.flips = 0; r.zip = null;
    }
    return;
  }
  { G.flash = 0.5; shake(14); play(reason === 'fell' ? 'fall' : 'caught'); radioLine(reason === 'fell' ? 'fall' : 'close', 'hunter'); if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(reason === 'fell' ? [60, 40, 60] : 120); }
  r.streak = 0; r.dashT = 0; r.brakeT = 0; r.zip = null; r.hero = false; r.heroArm = false;
  G.bullet = 0; G.counter = null; breakCombo(r);
  const who = G.mode === 'duo' ? `P${r.i + 1}: ` : '';
  showToast(`${who}${reason === 'fell' ? 'You fell between the buildings!' : 'The Hunter grabbed you!'}`, 2.2, true);
  if (r.lives <= 0) {
    r.alive = false;
    if (G.mode === 'solo') { G.lives = 0; setTimeout(() => finishSolo(false), 700); G.screen = 'ending'; }
    return;
  }
  const C = G.course;
  const chunk = C.chunks[C.chunkIndexAt(r.x)];
  r.x = chunk.startX + 60;
  const roof = C.roofAt(r.x);
  r.y = roof.top; r.vy = 0; r.onGround = true;
  r.hunterDist = HUNTER_START; r.invulnT = 1.6; r.stumbleT = 0; r.slideT = 0; r.slideQueued = false;
  r.freezeT = 0.9; r.hit.clear(); r.path = []; r.climb = null; r.flipT = -1; r.flips = 0; r.rollT = 0;
}

function updateRunner(r, dt) {
  if (!r.alive || r.finished) return;
  if (r.freezeT > 0) { r.freezeT -= dt; return; }
  const C = G.course, base = C.speed, ag = G.strategy.aggression;
  r.stumbleT = Math.max(0, r.stumbleT - dt);
  r.invulnT = Math.max(0, r.invulnT - dt);
  r.jumpBuf = Math.max(0, r.jumpBuf - dt);
  r.coyote = Math.max(0, r.coyote - dt);
  r.slideT = Math.max(0, r.slideT - dt);
  r.wallT = Math.max(0, r.wallT - dt);
  r.dashT = Math.max(0, r.dashT - dt);
  if (r.charges < MAX_CHARGES) { // dash refills over time
    r.refill += dt;
    if (r.refill >= DASH_REFILL) { r.refill = 0; r.charges++; if (!G.demo) { floatText(r.x, r.y - 90, 'Dash ready', COLORS.sodium); play('charge'); } }
  } else r.refill = 0;
  r.brakeT = Math.max(0, r.brakeT - dt);
  r.rollT = Math.max(0, r.rollT - dt);
  r.landT = Math.max(0, r.landT - dt);
  r.kickT = Math.max(0, r.kickT - dt);
  r.hStunT = Math.max(0, r.hStunT - dt);
  if (!r.onGround) r.airT += dt;
  if (r.flipT >= 0) {
    r.flipT += dt;
    if (r.flipT >= FLIP_T) { r.flipT = -1; r.flips++; }
  }

  r.vaultWait = false;
  if (r.jumpBuf > 0 && (r.onGround || r.coyote > 0) && !r.climb) {
    const runSpeed = C.speed * (r.stumbleT > 0 ? 0.45 : 1) * (r.dashT > 0 ? DASH_MULT : 1) * ((r.brakeT > 0 || r.brakeHeld) ? BRAKE_MULT : 1);
    const arc = r.onGround ? vaultArc(r, runSpeed) : null;
    if (arc && arc.wait) { r.jumpBuf = Math.max(r.jumpBuf, 0.04); r.vaultWait = true; }
  }
  if (r.jumpBuf > 0 && (r.onGround || r.coyote > 0) && !r.climb && !r.vaultWait) {
    const runSpeed = C.speed * (r.stumbleT > 0 ? 0.45 : 1) * (r.dashT > 0 ? DASH_MULT : 1) * ((r.brakeT > 0 || r.brakeHeld) ? BRAKE_MULT : 1);
    const arc = r.onGround ? vaultArc(r, runSpeed) : null;
    r.vy = -(arc ? arc.v : PHYS.JUMP_V); r.onGround = false; r.coyote = 0; r.jumpBuf = 0; r.slideT = 0; r.slideQueued = false;
    r.airT = 0; r.flips = 0; r.flipT = -1; r.demoFlip = false;
    r.jumpKind = jumpKindFor(r);
    r.vaultObs = arc ? arc.o : null; r.lowJump = !!arc;
    if (!arc && (r.jumpKind === 'vault' || r.jumpKind === 'kong')) r.jumpKind = 'jump';
    if (r.jumpKind === 'long' && !G.demo && G.levelTime - G.lastHero > 5) {
      const roof = C.roofAt(r.x), next = roof && C.buildings[C.buildings.indexOf(roof) + 1];
      if (next && next.x - (roof.x + roof.w) >= 130 && !roof.zip) { r.heroArm = true; G.lastHero = G.levelTime; }
    }
    recordJump(r); play(r.jumpKind === 'vault' || r.jumpKind === 'kong' ? 'vault' : 'jump');
  }

  const braking = r.brakeT > 0 || r.brakeHeld;
  const speed = base * (r.stumbleT > 0 ? 0.45 : 1) * (r.dashT > 0 ? DASH_MULT : 1) * (braking ? BRAKE_MULT : 1);
  if (r.dashT > 0 && !G.demo && G.time - (r.lastTrail || 0) > 0.05) { r.lastTrail = G.time; if (r.rig.L) r.trail.push({ x: r.x, y: r.y, L: cloneL(r.rig.L), life: 0.2 }); }
  const x0 = r.x;
  if (r.climb) {
    // ledge climb: pull up onto the higher roof (slower than jumping it)
    const c = r.climb;
    c.t += dt;
    const k = clamp(c.t / CLIMB_T, 0, 1), e = 1 - Math.pow(1 - k, 3);
    r.y = c.fromY + (c.toY - c.fromY) * e;
    r.x = c.x + 18 * k * k;
    if (k >= 1) { r.climb = null; r.y = c.toY; r.onGround = true; r.vy = 0; r.landT = 0.12; }
  } else if (r.zip) {
    const z = r.zip;
    r.x += base * ZIP_MULT * dt;
    const cy = z.y0 + (z.y1 - z.y0) * clamp((r.x - z.x0) / (z.x1 - z.x0), 0, 1);
    r.y += (cy + ZIP_HANG - r.y) * (1 - Math.exp(-dt * 25));
    r.vy = 0; r.onGround = false;
    if (Math.random() < 0.9) G.fx.push({ x: r.x + 2, y: cy + 2, vx: -120 - Math.random() * 160, vy: -Math.random() * 120 + 40, life: 0.25 + Math.random() * 0.2, max: 0.45, color: Math.random() < 0.5 ? '#ffd36e' : '#fff3c4', size: 2 });
    for (const c of z.coins) {
      if (c.taken || r.x < z.x0 + (z.x1 - z.x0) * c.u) continue;
      c.taken = true; r.loot++; G.stats.loot++;
      if (G.mode === 'solo' && !G.demo) G.score += 50;
      floatText(r.x, cy + 10, '+50', COLORS.cash); play('coin'); addStyle(r, 0, 'Cash');
    }
    if (r.x >= z.x1 - 2) { r.zip = null; r.vy = 0; r.jumpKind = 'fall'; r.airT = 0; }
  } else {
    r.x += speed * dt;
    // running into the side of a higher roof: grab the ledge and climb if you can reach it
    const front = C.roofAt(r.x + 12);
    if (front && front.x > r.x - 12 && front.top < r.y - 6) {
      r.x = Math.max(x0, front.x - 12.5);
      const reach = r.y - front.top;
      if (reach < 95 && (r.onGround || reach < 75)) { // a near miss: grab the ledge instead of falling
        r.climb = { t: 0, fromY: r.y, toY: front.top, x: r.x, wallX: front.x };
        r.onGround = false; r.vy = 0; r.flipT = -1; r.flips = 0; r.slideT = 0;
        if (r.wallT <= 0) { G.stats.hits.gap++; G.stats.recent.gap++; r.wallT = 0.6; r.streak = 0; breakCombo(r); if (!G.demo) showToast('Wall! Jump earlier to skip the climb.', 1.6, true); }
        play('climb');
      }
    }
  }

  const prevY = r.y;
  if (!r.onGround && !r.climb && !r.zip) { r.vy += PHYS.G * dt; r.y += r.vy * dt; }
  // grab a zipline: your body crosses the cable near its start
  const za = r.lastRoof && r.lastRoof.zip;
  if (za && !za.used && !r.zip && !r.onGround && !r.climb && r.x >= za.x0 - 6 && r.x <= za.x0 + 150) {
    const cy = za.y0 + (za.y1 - za.y0) * (r.x - za.x0) / (za.x1 - za.x0);
    if (cy > r.y - ZIP_HANG - 24 && cy < r.y - 14) {
      r.zip = za; za.used = !G.demo; r.vy = 0; r.flipT = -1; r.flips = 0; r.hero = false; r.heroArm = false; G.bullet = 0;
      G.stats.zips++; play('zip'); addStyle(r, 40, 'Zipline');
      if (!G.demo) floatText(r.x + 30, r.y - 110, 'Zipline!', COLORS.p1, true);
    }
  }
  if (r.heroArm && !r.onGround && r.vy > -420) {
    r.heroArm = false; r.hero = true; G.stats.heroLeaps++;
    bulletTime(0.8, 0.28);
    floatText(r.x + 40, r.y - 120, 'Hero leap! Tap to flip', COLORS.p1, true);
  }
  const roof = C.roofAt(r.x);
  if (r.climb || r.zip) { /* hands on the ledge or the cable */ }
  else if (r.onGround) {
    if (!roof || roof.top > r.y + 1) { r.onGround = false; r.coyote = 0.09; r.vy = 0; r.airT = 0; r.jumpKind = 'fall'; r.flips = 0; }
  } else if (roof && r.vy >= 0 && prevY <= roof.top + 1 && r.y >= roof.top) {
    const impact = r.vy;
    r.y = roof.top; r.vy = 0; r.onGround = true;
    if (r.slideQueued) { r.slideT = 0.5; r.slideQueued = false; }
    const wld = worldOf(G.levelIdx);
    if (wld === 'harbour') { burst(r.x, r.y, '#9fd3ffcc', 10, 220, 140, 2); if (impact > 700) play('splash'); }
    else if (wld === 'glass') burst(r.x, r.y, '#bfe6ff88', 6, 160, 50, 2);
    else burst(r.x, r.y, '#e8c49a99', 9, 180, 60, 3);
    land(r, impact);
  }
  if (r.onGround && roof) { r.lastRoof = roof; r.lowJump = false; }
  if (!G.demo && roof && r.onGround && G.levelTime > 2.5) {
    const ahead = roof.obs.find((o) => !o.broken && o.x - r.x > 220 && o.x - r.x < 460);
    const wld = worldOf(G.levelIdx);
    if (ahead && wld === 'glass' && ahead.type === 'sign' && !HINTS.laser) { HINTS.laser = true; showToast('Laser gate: slide under, or run through when it turns green', 2.8); }
    else if (ahead && OBSTACLE_TYPES[ahead.type].kind === 'jump' && r.charges > 0 && !HINTS.smash && G.levelTime > 6) {
      HINTS.smash = true; showToast(G.inputMode === 'touch' ? 'Swipe right to dash and smash through it' : 'Dash (→) into it to smash it', 2.6);
    }
  }
  if (!G.demo && !G.zipHinted && r.lastRoof?.zip && r.lastRoof.zip.x0 - r.x < 420 && r.lastRoof.zip.x0 > r.x) {
    G.zipHinted = true; showToast('Zipline ahead: jump near the edge to grab it', 2.4);
  }

  // obstacles
  const h = r.slideT > 0 && r.onGround ? PHYS.SLIDE_H : PHYS.RUN_H;
  if (roof) {
    for (const o of roof.obs) {
      if (r.hit.has(o.id)) continue;
      const inX = r.x + 11 > o.x && r.x - 11 < o.x + o.w, inY = r.y > o.y1 + 2 && r.y - h < o.y2 - 2;
      const solid = obstacleActive(o, G.levelIdx, G.time);
      // glass towers: running upright through a laser gate while it is switched off is a timing trick
      if (inX && inY && !solid && !o.broken && o.type === 'sign') o.timedBy = r.i;
      if (inX && inY && solid) {
        // dashing straight into a crate or barrier smashes it instead of tripping you
        if (r.dashT > 0 && OBSTACLE_TYPES[o.type].kind === 'jump') { smash(r, o); continue; }
        r.hit.add(o.id);
        if (r.invulnT <= 0) {
          r.stumbleT = 0.45; r.invulnT = 0.8; r.dashT = 0;
          G.stats.hits[o.type]++; G.stats.recent[o.type]++;
          if (r.streak >= 3 && !G.demo) floatText(r.x, r.y - 90, 'Streak lost', '#ff8fa3');
          r.streak = 0; r.perfectId = null; shake(7); play('hit'); radioLine('hit', 'hunter'); breakCombo(r);
          burst(o.x, r.y - 30, o.type === 'sign' ? '#ff4fd8' : '#ffb547', 14, 260, 200, 3);
          r.hunterDist -= 10 + 25 * ag;
          if (navigator.vibrate && !G.demo) navigator.vibrate(40);
        }
      }
      // cleared cleanly: build a streak; every 3 in a row earns a dash charge
      if (!r.hit.has(o.id) && !r.passed.has(o.id) && o.x + o.w < r.x - 12) {
        r.passed.add(o.id); G.stats.cleanClears++;
        if (o.timedBy === r.i && !G.demo) { addStyle(r, 25, 'Laser timed'); floatText(o.x + o.w / 2, o.y1 - 30, 'Timed it!', '#7dff9a', true); play('perfect'); bumpStreak(r); continue; }
        addStyle(r, 5, OBSTACLE_TYPES[o.type].kind === 'slide' ? 'Slide' : r.jumpKind === 'vault' ? 'Vault' : r.jumpKind === 'kong' ? 'Dive vault' : 'Clean');
        if (!bumpStreak(r)) { floatText(o.x + o.w / 2, o.y1 - 14, r.jumpKind === 'vault' ? 'Vault' : r.jumpKind === 'kong' && !r.onGround ? 'Dive vault' : 'Clean', '#ffffffcc'); play('clean', r.streak); }
        if (r.perfectId === o.id) { r.perfectId = null; G.stats.perfects++; addStyle(r, 30, 'Perfect'); floatText(o.x + o.w / 2, o.y1 - 40, 'Perfect!', COLORS.ice, true); play('perfect'); radioLine('perfect', 'driver'); }
        if (r.streak === 6 || r.streak === 12) radioLine('streak', 'driver');
      }
    }
    for (const it of roof.items) {
      if (r.taken.has(it.id)) continue;
      if (it.x < r.x - 40) { if (it.type === 'loot' && !it.missed) { it.missed = true; G.stats.lootMissed++; } continue; }
      if (Math.abs(it.x - r.x) < 28 && it.y > r.y - h - 24 && it.y < r.y + 12) {
        r.taken.add(it.id);
        if (it.type === 'loot') { r.loot++; G.stats.loot++; if (G.mode === 'solo' && !G.demo) G.score += 50; floatText(it.x, it.y - 18, '+50', COLORS.cash); burst(it.x, it.y, '#f5c542', 8, 160, 120, 2.5); play('coin'); addStyle(r, 0, 'Cash'); }
        else { r.hunterDist = Math.min(HUNTER_MAX, r.hunterDist + 120); showToast('💨 Smoke bomb! The Hunter lost sight of you.', 2); }
      }
    }
  }

  // the Hunter: closes in when you slow down, presses harder when aggressive
  const lost = base * dt - (r.x - x0);
  r.hunterDist += ((r.invulnT <= 0 ? 10 : 0) - (3 + 10 * ag)) * dt - lost * 0.9;
  if (r.knockV > 0) { r.hunterDist += r.knockV * dt; r.knockV = Math.max(0, r.knockV - 900 * dt); }
  r.hunterDist = Math.min(HUNTER_MAX, r.hunterDist);
  // he is about to grab you: time slows and you get one chance to kick him away
  if (!G.demo && G.mode === 'solo' && !G.counter && r.hunterDist < 36 && r.freezeT <= 0 && !r.zip && G.levelTime >= G.counterReady) {
    G.counter = { t: 0.95, max: 0.95 }; bulletTime(0.95, 0.15); play('alert');
  }
  if (G.counter) r.hunterDist = Math.max(r.hunterDist, 15);
  if (G.mode === 'solo' && !G.demo) G.score += (r.x - x0) / 40;
  r.phase += (r.x - x0) / 30;

  if (r.y > H + 80) { G.stats.hits.gap++; G.stats.recent.gap++; caught(r, 'fell'); return; }
  if (r.hunterDist <= 14) { caught(r, 'caught'); return; }
  if (!G.demo) {
    if (r.hunterDist < 45) r.inDanger = true;
    else if (r.inDanger && r.hunterDist > 90) {
      r.inDanger = false; G.stats.closeCalls++; addStyle(r, 50, 'Close call');
      floatText(r.x, r.y - 110, 'Close call!', COLORS.hunter, true); play('closeCall'); radioLine('close', 'hunter');
    }
    const danger = 1 - clamp(r.hunterDist / HUNTER_MAX, 0, 1);
    Music.setIntensity((danger - 0.3) / 0.6);
    if (danger > 0.72 && G.time - (G.lastBeat || 0) > 0.75) { G.lastBeat = G.time; play('heartbeat'); }
  }
  r.path.push([r.x, r.y, r.onGround ? 0 : 1, r.slideT > 0 && r.onGround ? 1 : 0, r.zip ? 1 : 0]);
  if (r.path.length > 700) r.path.splice(0, 100);
  if (C.escapeX != null && r.x >= C.escapeX) {
    r.finished = true;
    if (G.mode === 'solo' && !G.demo) startFinale(r);
    else if (G.mode === 'solo') { G.screen = 'ending'; setTimeout(() => finishSolo(true), 900); }
    else { G.screen = 'ending'; setTimeout(() => finishDuo(r), 900); }
  }
}

// Landing: finish or fail tricks, roll out of big drops.
function land(r, impact) {
  r.rig.impact(Math.min(impact, 1400) * 0.3);
  let sloppy = false;
  if (r.flipT >= 0) { // still spinning when you hit the roof
    if (r.flipT / FLIP_T > 0.7) r.flips++;
    else sloppy = true;
    r.flipT = -1;
  }
  if (sloppy) {
    r.flips = 0; r.stumbleT = 0.4; r.streak = 0; r.hunterDist -= 18; breakCombo(r); if (r.hero) { r.hero = false; G.bullet = 0; }
    floatText(r.x, r.y - 90, 'Sloppy landing', '#ff8fa3', true); play('sloppy'); shake(5);
    return;
  }
  if (r.flips > 0) {
    const n = Math.min(r.flips, 2), pts = TRICK_POINTS[n] * (r.hero ? 2 : 1);
    G.stats.tricks += n;
    addStyle(r, pts, n === 2 ? 'Double flip' : 'Flip');
    floatText(r.x, r.y - 100, `${n === 2 ? 'Double flip' : 'Flip'}${r.hero ? ' x2' : ''}`, COLORS.sodium, true);
    play('trick', n); burst(r.x, r.y - 20, COLORS.sodium, 14, 240, 160, 3);
    bumpStreak(r);
    if (n === 2) radioLine('perfect', 'driver');
    r.flips = 0;
  }
  if (r.hero) { r.hero = false; G.bullet = Math.min(G.bullet, 0.05); addStyle(r, 40, 'Hero leap'); }
  if (impact > 1150 || r.airT > 0.85) { r.rollT = ROLL_T; G.stats.rolls++; play('roll'); addStyle(r, 10, 'Roll'); if (!G.demo) floatText(r.x, r.y - 70, 'Roll', '#ffffffcc'); }
  else { r.landT = 0.14; play('land', Math.min(1, impact / 1400)); }
  r.airT = 0;
}

// The Hunter retraces your exact path: he jumps where you jumped and slides where you slid.
function hunterSpot(r) {
  const hx = r.x - r.hunterDist, P = r.path;
  for (let i = P.length - 1; i > 0; i--) {
    if (P[i - 1][0] <= hx) {
      const a = P[i - 1], b = P[i], k = b[0] === a[0] ? 0 : (hx - a[0]) / (b[0] - a[0]);
      return { x: hx, y: a[1] + (b[1] - a[1]) * clamp(k, 0, 1), air: a[2], slide: a[3], zip: a[4], rising: b[1] < a[1] };
    }
  }
  const roof = G.course.roofAt(hx);
  return { x: hx, y: roof ? roof.top : r.y, air: 0, slide: 0, rising: false };
}

function animate(r, dt) {
  if (!r.onGround) r.airPhase += dt * 16;
  // vertical camera: follows the roof you are on (not every jump), eased
  if (r.onGround || r.climb) r.camRef = r.y;
  const ref = r.camRef ?? r.y;
  const tgt = clamp((Math.max(ref, Math.min(r.y, ref + 90)) - 400) * 0.5, -60, 40);
  r.camY = r.camY == null ? tgt : r.camY + (tgt - r.camY) * (1 - Math.exp(-dt * 3.5));
  r.rig.update(dt, runnerRigState(r), r.x, r.y, 1);
  const h = hunterSpot(r);
  r.hspot = h;
  r.hrig.update(dt, hunterRigState(r, h, dt), h.x, h.y, 1);
  // footsteps: the runner's trainers, and the Hunter's boots getting louder as he closes in
  if (G.screen === 'play' && r.i === 0) {
    const wet = G.atm?.rain || 0;
    if (r.rig.steps !== r.stepSeen) { r.stepSeen = r.rig.steps; if (r.onGround && r.rig.mode === 'run') play('step', 0.75, false, wet); }
    if (r.hrig.steps !== r.hStepSeen) { r.hStepSeen = r.hrig.steps; if (!h.air && r.hrig.mode === 'run') play('step', clamp(1.1 - r.hunterDist / 300, 0, 1), true, wet); }
  }
}

function timeToLand(x, y, vy, vx) {
  const C = G.course;
  let py = y;
  for (let t = 0.02; t < 1.2; t += 0.02) {
    const ny = y + vy * t + PHYS.G * t * t / 2;
    const roof = C.roofAt(x + vx * t);
    if (roof && vy + PHYS.G * t > 0 && py <= roof.top + 1 && ny >= roof.top) return t;
    py = ny;
  }
  return 9;
}

function runnerRigState(r) {
  if (r.finished) return { mode: 'pose', P: POSES.celebrate };
  if (r.zip) { const z = r.zip; const cy = z.y0 + (z.y1 - z.y0) * clamp((r.x - z.x0) / (z.x1 - z.x0), 0, 1); return { mode: 'zip', cableDy: cy - r.y }; }
  if (r.climb) { const c = r.climb; return { mode: 'climb', wallX: (c.wallX ?? r.x + 12.5) - r.x, ledgeY: c.toY - r.y, k: clamp(c.t / CLIMB_T, 0, 1) }; }
  const air = () => {
    const o = r.vaultObs;
    return { vy: r.vy, airT: r.airT, kind: r.jumpKind, tLand: timeToLand(r.x, r.y, r.vy, Math.max(120, r.rig.speed)),
      obs: o && r.lowJump ? { x0: o.x - r.x, x1: o.x + o.w - r.x, top: o.y1 - r.y } : null };
  };
  if (r.flipT >= 0) return { mode: 'flip', p: r.flipT / FLIP_T, ...air() };
  if (r.rollT > 0) return { mode: 'roll', p: 1 - r.rollT / ROLL_T };
  if (!r.onGround) return { mode: 'air', ...air() };
  if (r.slideT > 0) return { mode: 'slide' };
  if (r.kickT > 0) return { mode: 'kick' };
  if (r.stumbleT > 0) return { mode: 'run', stumble: true };
  if (r.brakeT > 0 || r.brakeHeld) return { mode: 'run', brake: true };
  return { mode: 'run', dash: r.dashT > 0, landing: r.landT > 0 };
}

function hunterRigState(r, h, dt) {
  if (r.hPrevY != null && dt > 0) r.hVy += ((h.y - r.hPrevY) / dt - r.hVy) * (1 - Math.exp(-dt * 20));
  r.hPrevY = h.y;
  r.hAirT = h.air ? r.hAirT + dt : 0;
  if (r.hStunT > 0) return { mode: 'pose', P: { ...POSES.blasted, hipY: 29, rot: 0 } };
  if (h.zip) return { mode: 'zip', cableDy: -ZIP_HANG };
  if (h.air) return { mode: 'air', vy: r.hVy, airT: r.hAirT, kind: 'jump', tLand: timeToLand(h.x, h.y, r.hVy, Math.max(120, r.hrig.speed)) };
  if (h.slide) return { mode: 'slide' };
  return { mode: 'run' };
}

function updateBirds(r, dt) {
  for (const b of G.course.buildings) {
    if (!b.birds || b.x > r.x + 900 || b.x + b.w < r.x - 400) continue;
    for (const bd of b.birds) {
      bd.t += dt;
      if (!bd.fly && Math.abs(bd.x - r.x) < 120) {
        bd.fly = true; bd.vx = bd.dir * (70 + Math.random() * 90); bd.vy = -170 - Math.random() * 90;
        if (G.time - (G.lastFlap || 0) > 0.4) { G.lastFlap = G.time; play('flap'); }
      }
      if (bd.fly) { bd.x += bd.vx * dt; bd.y += bd.vy * dt; bd.vy -= 30 * dt; }
    }
  }
}

// Gradual speed-up: the further you get, the faster everyone runs (Hunter included),
// the music speeds up and the wind gets louder. Each step up is announced on screen.
function rampSpeed(dt) {
  const C = G.course, r = G.runners[0];
  if (!C || !r || G.demo || G.fin) return;
  // Grows with distance AND with time, so it keeps climbing even if you fall and restart a section,
  // and never drops back within a level.
  const k = Math.max(progressOf(r), Math.min(1, G.levelTime / RAMP_SECONDS));
  const target = C.baseSpeed * (1 + SPEED_RAMP * k);
  if (target > C.speed) C.speed += (target - C.speed) * Math.min(1, dt * 1.5);
  const m = C.speed / C.baseSpeed;
  Music.setSpeed(m);
  Ambience.setRush((m - 1) / SPEED_RAMP);
  const step = Math.floor((m - 1) / 0.1 + 0.02); // 1 = +10%, 2 = +20%, 3 = +30%
  if (step > (G.speedStep || 0)) {
    G.speedStep = step;
    if (G.screen === 'play') { floatText(r.x + 40, r.y - 95, `Faster! x${m.toFixed(1)}`, COLORS.sodium, true); play('speedUp'); }
  }
}

function update(dt) {
  G.levelTime += dt;
  const Cb = G.combo;
  if (Cb.t > 0) { Cb.t -= dt; if (Cb.t <= 0) { Cb.n = 0; Cb.mult = 1; } }
  if (Cb.labelT > 0) Cb.labelT -= dt;
  if (G.runners[0]) updateBirds(G.runners[0], dt);
  for (const r of G.runners) { for (const t of r.trail) t.life -= dt; r.trail = r.trail.filter((t) => t.life > 0); }
  ensureCourse();
  rampSpeed(dt);
  for (const r of G.runners) { updateRunner(r, dt); animate(r, dt); }
  if (G.mode === 'duo' && G.screen === 'play' && G.runners.every((r) => !r.alive)) {
    G.screen = 'ending';
    setTimeout(() => finishDuo(null), 700);
  }
}

// ---------------------------------------------------------------- input
const touches = new Map();
function zoneAction(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const x = (clientX - rect.left) / rect.width, y = (clientY - rect.top) / rect.height;
  if (G.mode === 'duo') {
    const p = x < 0.5 ? 0 : 1;
    return { p, action: y < 0.5 ? 'jump' : 'slide' };
  }
  return { p: 0, action: x < 0.33 ? 'slide' : 'jump' };
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  unlock();
  if (e.pointerType === 'touch' || e.pointerType === 'pen') G.inputMode = 'touch';
  if (G.tut?.active) { // the Skip chip at the top of the tutorial prompt
    const rect = canvas.getBoundingClientRect(), x = (e.clientX - rect.left) / rect.width * W, y = (e.clientY - rect.top) / rect.height * H;
    if (Math.abs(x - W / 2) < 115 && y > 50 && y < 92) { G.tut.active = null; tutFinish(true); return; }
  }
  if (G.screen === 'finale') { if (G.fin.t > 0.6) endFinale(); return; }
  const z = zoneAction(e.clientX, e.clientY);
  if (G.screen === 'play') { const rect = canvas.getBoundingClientRect(); G.ripples = (G.ripples || []).slice(-5); G.ripples.push({ x: (e.clientX - rect.left) / rect.width * W, y: (e.clientY - rect.top) / rect.height * H, t: 0, c: z.action === 'jump' ? '139,233,255' : z.action === 'slide' ? '255,181,71' : '255,255,255' }); }
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), z, done: false });
  act(z.p, z.action);
}, { passive: false });
// Swipes add to the tap: swipe right = dash, swipe left = brake, swipe down = slide, swipe up = jump.
canvas.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId);
  if (!t || t.done || performance.now() - t.t > 400) return;
  const k = 30 / Math.max(cssScale, 0.5);
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  if (Math.abs(dx) > k && Math.abs(dx) > Math.abs(dy)) { act(t.z.p, dx > 0 ? 'dash' : 'brake'); t.done = true; }
  else if (Math.abs(dy) > k) { act(t.z.p, dy > 0 ? 'slide' : 'jump'); t.done = true; }
});
const endTouch = (e) => touches.delete(e.pointerId);
canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

addEventListener('keydown', (e) => {
  const k = e.key;
  if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();
  if (e.repeat) return;
  unlock();
  G.inputMode = 'keys';
  if (k === 'Escape' && G.tut && G.screen === 'play') { G.tut.active = null; tutFinish(true); return; }
  if (G.screen === 'finale') { if (G.fin.t > 0.6) endFinale(); return; }
  if (k === 'Escape' && !$('howtoSheet').classList.contains('hidden')) { hide('howtoSheet'); return; }
  if (k === 'Escape' || k === 'p' || k === 'P') { G.screen === 'play' ? pause() : G.screen === 'paused' && resume(); return; }
  if (G.counter && G.screen === 'play' && G.runners[0]) { resolveCounter(G.runners[0]); return; }
  if (k === 'm' || k === 'M') { toggleSetting('music'); return; }
  if (k === 'v' || k === 'V') { toggleSetting('voice'); return; }
  if (G.screen === 'intro' && (k === 'Enter' || k === ' ') && !$('startBtn').disabled) { beginPlay(); return; }
  if (G.screen === 'menu' && k === 'Enter') { startGame('solo', chosenLevel); return; }
  if (G.mode === 'duo') {
    if (k === 'w' || k === 'W') act(0, 'jump');
    if (k === 's' || k === 'S') act(0, 'slide');
    if (k === 'ArrowUp') act(1, 'jump');
    if (k === 'ArrowDown') act(1, 'slide');
    return;
  }
  if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') act(0, 'jump');
  if (k === 'ArrowDown' || k === 's' || k === 'S') act(0, 'slide');
  if (k === 'ArrowRight' || k === 'd' || k === 'D') act(0, 'dash');
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { act(0, 'brake'); if (G.runners[0] && G.screen === 'play') G.runners[0].brakeHeld = true; }
});
addEventListener('keyup', (e) => {
  if (['ArrowLeft', 'a', 'A'].includes(e.key) && G.runners[0]) G.runners[0].brakeHeld = false;
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---------------------------------------------------------------- rendering
function line(a, b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }

function drawLane(r, top, height, cropTop = 0) {
  const li = G.levelIdx, C = G.course, F = G.fin, TAU = Math.PI * 2;
  const s = height / (H - cropTop); // cropTop trims empty sky so split-screen runners stay big
  const viewW = W / s;
  const camX = F ? F.camX : r.x - G.camRX;
  const camY = r.camY || 0;
  const RXs = r.x - camX;
  ctx.save();
  if (G.shake > 0) ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
  ctx.beginPath(); ctx.rect(0, top, W, height); ctx.clip();
  ctx.translate(0, top);
  ctx.scale(s, s);
  ctx.translate(0, -cropTop);
  const Z = F ? { z: F.zoom, x: F.fx, y: F.fy } : G.cine > 0.01 ? { z: 1 + 0.14 * G.cine, x: r.x + 50, y: r.y - 50 } : null;
  if (Z && Z.z > 1.001) { const fx = Z.x - camX, fy = Z.y - camY; ctx.translate(fx, fy); ctx.scale(Z.z, Z.z); ctx.translate(-fx, -fy); }
  const atm = G.atm = atmosphere(timeOfDay(li, G.demo ? 0.3 : progressOf(r)));
  drawSky(ctx, camX, camY, viewW, li, G.time, G.bolt || 0, atm);

  ctx.save();
  ctx.translate(0, -camY);
  drawGaps(ctx, C.buildings, camX, viewW, li);
  // 3D depth: vanishing point in the middle of the view, just above the rooftops
  const vp = { x: viewW * 0.5, y: camY + 120, k: 0.16 };
  for (const b of C.buildings) drawBuildingDepth(ctx, b, camX, viewW, li, vp);
  for (const b of C.buildings) drawBuilding(ctx, b, camX, viewW, li, G.time, C.escapeX);
  const fb = C.escapeX != null && C.buildings.find((b) => b.finale);
  if (fb && C.escapeX - camX < viewW + 320) drawHelicopter(ctx, fb, camX, C.escapeX, G.time, F ? F.lift : 0);
  for (const b of C.buildings) {
    if (b.zip && b.zip.x0 - camX < viewW + 40 && b.zip.x1 - camX > -40) drawZip(b.zip, camX, r);
    if (b.birds && b.x - camX < viewW + 60 && b.x + b.w - camX > -60) for (const bd of b.birds) drawBird(bd, camX);
  }
  for (const b of C.buildings) {
    if (b.x - camX > viewW || b.x + b.w - camX < 0) continue;
    for (const o of b.obs) drawObstacle(ctx, o, camX, b, li, G.time, vp);
    for (const it of b.items) if (!r.taken.has(it.id) && it.type === 'loot') drawLoot(ctx, it, camX, G.time);
  }
  const shadow = (x, y) => {
    const roof = C.roofAt(x + camX); if (!roof) return;
    const h = roof.top - y; if (h < -4) return;
    const k = clamp(1 - h / 220, 0.15, 1);
    ctx.fillStyle = `rgba(0,0,0,${0.42 * k})`; ctx.beginPath(); ctx.ellipse(x, roof.top - 1, 16 * k + 5, 3.5 * k + 1, 0, 0, TAU); ctx.fill();
  };
  // other runner (ghost) in duo
  for (const o of G.runners) {
    if (o === r || !o.alive) continue;
    const ox = o.x - camX;
    if (ox > -50 && ox < viewW + 50) { ctx.globalAlpha = 0.35; drawRig(ctx, o.rig, camX, { color: o.color, bag: true }); ctx.globalAlpha = 1; }
  }
  // hunter
  if (F) {
    shadow(F.hx - camX, F.hy);
    drawRig(ctx, r.hrig, camX, { outfit: 'hunter', time: G.time, flap: Math.min(1, r.hrig.speed / 350), torch: F.hState === 'run' });
  } else if (r.alive) {
    const h = r.hspot || hunterSpot(r);
    shadow(RXs - r.hunterDist, h.y);
    drawRig(ctx, r.hrig, camX, { outfit: 'hunter', time: G.time, flap: Math.min(1, r.hrig.speed / 350), torch: true, glow: 'rgba(255,59,92,0.35)' });
  }
  // dash afterimages
  for (const t of r.trail) {
    ctx.globalAlpha = t.life * 1.5;
    drawJoints(ctx, t.L, t.x - camX, t.y, 1, { color: '#8be9ff' });
  }
  ctx.globalAlpha = 1;
  // runner
  if (r.alive && !(r.invulnT > 0 && Math.floor(G.time * 12) % 2 === 0)) {
    if (r.dashT > 0) { // speed lines
      ctx.strokeStyle = '#8be9ff66'; ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) { const ly = r.y - 10 - i * 11; const len = 40 + ((G.time * 900 + i * 37) % 60); ctx.beginPath(); ctx.moveTo(RXs - 30 - len, ly); ctx.lineTo(RXs - 24, ly); ctx.stroke(); }
    }
    if (!F || F.phase !== 'climb') shadow(RXs, r.y);
    drawRig(ctx, r.rig, camX, {
      outfit: r.i === 1 ? null : 'runner', color: r.color, bag: true, scarf: COLORS.sodium, time: G.time, glow: 'rgba(139,233,255,0.4)',
      gun: F && F.gunOut ? { spin: F.spin } : null,
    });
  }
  if (F) drawFinaleFx(F, camX);
  if (G.counter && r.alive) drawCounterPrompt(RXs - r.hunterDist, (r.hspot || hunterSpot(r)).y - 42);
  // particles + floating text (world space)
  for (const p of G.fx) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.color;
    if (p.shard) { ctx.save(); ctx.translate(p.x - camX, p.y); ctx.rotate(p.rot); ctx.beginPath(); ctx.moveTo(-p.size / 2, -p.size / 3); ctx.lineTo(p.size / 2, -p.size / 2); ctx.lineTo(p.size / 3, p.size / 2); ctx.closePath(); ctx.fill(); ctx.restore(); }
    else if (p.puff) { ctx.globalAlpha *= 0.55; ctx.beginPath(); ctx.arc(p.x - camX, p.y, p.size, 0, Math.PI * 2); ctx.fill(); }
    else ctx.fillRect(p.x - camX - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  for (const f of G.floats) {
    ctx.globalAlpha = clamp(f.life * 2, 0, 1);
    ctx.font = f.big ? `900 24px ${DISPLAY}` : `700 15px ${FONT}`;
    ctx.lineWidth = 4; ctx.strokeStyle = '#130e2ecc'; ctx.strokeText(f.text, f.x - camX, f.y);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x - camX, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawWeather(ctx, camX, viewW, li, G.time, atm);
  drawForeground(ctx, camX, viewW, G.time, li);
  ctx.restore();
}

function drawZip(z, camX, r) {
  const x0 = z.x0 - camX, x1 = z.x1 - camX;
  ctx.fillStyle = '#1c1538';
  ctx.fillRect(x0 - 3, z.y0 - 8, 6, z.topA - z.y0 + 2); ctx.fillRect(x1 - 3, z.y1 - 8, 6, z.topB - z.y1 + 2);
  ctx.fillStyle = COLORS.sodium; ctx.fillRect(x0 - 4, z.y0 - 10, 8, 5); ctx.fillRect(x1 - 4, z.y1 - 10, 8, 5);
  ctx.strokeStyle = '#d6cff0'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x0, z.y0); ctx.lineTo(x1, z.y1); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x0, z.y0 - 1); ctx.lineTo(x1, z.y1 - 1); ctx.stroke();
  if (!z.used && r.zip !== z) { // the grip, pulsing so you notice it
    const p = 0.5 + 0.5 * Math.sin(G.time * 6);
    ctx.fillStyle = `rgba(139,233,255,${0.25 + 0.35 * p})`; ctx.beginPath(); ctx.arc(x0 + 10, z.y0 + 8, 9 + p * 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COLORS.p1; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x0 + 6, z.y0 + 1); ctx.lineTo(x0 + 10, z.y0 + 14); ctx.lineTo(x0 + 14, z.y0 + 1); ctx.stroke();
  }
  for (const c of z.coins) if (!c.taken) drawLoot(ctx, { x: z.x0 + (z.x1 - z.x0) * c.u, y: z.y0 + (z.y1 - z.y0) * c.u + 20, id: c.id }, camX, G.time);
}

function drawBird(b, camX) {
  const x = b.x - camX, y = b.y;
  ctx.fillStyle = '#9a92b8';
  ctx.save(); ctx.translate(x, y); ctx.scale(b.dir, 1);
  if (!b.fly) {
    const peck = Math.max(0, Math.sin(b.t * 2.3)) > 0.93 ? 3 : 0;
    ctx.beginPath(); ctx.ellipse(0, -4, 6, 4, -0.15, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(5, -8 + peck, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-9, -5, 4, 2);
  } else {
    const w = Math.sin(b.t * 28) * 7;
    ctx.beginPath(); ctx.ellipse(0, 0, 6, 3, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#9a92b8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-7, -w); ctx.lineTo(0, -1); ctx.lineTo(5, -w * 0.8); ctx.stroke();
  }
  ctx.restore();
}

function drawCounterPrompt(x, y) {
  const C = G.counter, k = clamp(C.t / C.max, 0, 1);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = COLORS.sodium; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, 18 + 56 * k, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = COLORS.sodium; ctx.font = `800 24px ${FONT}`; ctx.textAlign = 'center';
  ctx.lineWidth = 5; ctx.strokeStyle = COLORS.ink; ctx.lineJoin = 'round';
  const label = matchMedia('(pointer: coarse)').matches ? 'Tap to kick!' : 'Press any key!';
  ctx.strokeText(label, x, y - 34 - 56 * k * 0.4); ctx.fillText(label, x, y - 34 - 56 * k * 0.4);
}

function drawCineOverlay() {
  const k = G.cine;
  if (k < 0.01) return;
  ctx.fillStyle = `rgba(36,16,76,${0.2 * k})`; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, 34 * k); ctx.fillRect(0, H - 34 * k, W, 34 * k);
}

// ---------------------------------------------------------------- finale: slow-motion shot at the helicopter
function startFinale(r) {
  const C = G.course, b = C.buildings.find((x) => x.finale);
  const gap = clamp(r.hunterDist + 60, 250, 300);
  G.fin = {
    t: 0, r, b, v: C.speed, facing: 1, phase: 'skid',
    hx: r.x - gap, hy: b.top, hvx: 0, hvy: 0, hrot: 0, hState: 'run', bounced: false,
    gunOut: false, spin: 0, fired: false, hitT: -1, bullet: null, rings: [], flash: 0, mx: 0, my: 0, casing: null, cap: null,
    zoom: 1, bars: 0, lift: 0, liftV: 0, camX: r.x - G.camRX, fx: r.x - gap / 2, fy: r.y - 45, done: false,
  };
  G.screen = 'finale'; G.slow = 1; G.bullet = 0; G.cine = 0; G.counter = null;
  $('pauseBtn').classList.add('hidden');
  G.toast = null; G.tipBanner = null;
  Music.duck(true); Voice.stop();
  play('brake'); play('chopper', 6);
}

function fire(F) {
  const r = F.r, h = handWorld(r.rig);
  F.fired = true; F.fireT = F.t;
  F.mx = h.x + h.dx * 16; F.my = h.y + h.dy * 16 - 1;
  F.bullet = { x: F.mx, y: F.my, vx: 1700 * F.facing, ringT: 0 };
  F.flash = 1;
  F.casing = { x: F.mx + 14, y: F.my - 4, vx: 140, vy: -300, rot: 0, bounces: 0 };
  burst(F.mx, F.my, '#ffe39a', 8, 260, 120, 2.5);
  play('gunshot'); play('shell'); shake(7);
  if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(60);
}

function updateFinale(dt) {
  const F = G.fin, r = F.r, b = F.b, TAU = Math.PI * 2;
  F.t += dt;
  const T = F.t;
  const sdt = dt * G.slow;
  let rs;
  if (F.phase === 'skid') {
    F.v = Math.max(0, F.v - 1200 * dt); r.x += F.v * dt; r.phase += (F.v * dt) / 30;
    if (Math.random() < 0.7) burst(r.x + 8, r.y - 2, '#cfc6ee88', 1, 140, 50, 2);
    rs = F.v > 150 ? { mode: 'run', brake: true } : { mode: 'brake' };
    if (F.v <= 0 || T > 0.5) { F.phase = 'turn'; F.turnT = T; F.facing = -1; play('slowmo'); }
  } else if (F.phase === 'turn') {
    rs = { mode: 'pose', P: POSES.draw };
    if (T - F.turnT > 0.16) F.gunOut = true;
    if (T - F.turnT > 0.38) { F.phase = 'aim'; F.aimT = T; }
  } else if (F.phase === 'aim') {
    rs = { mode: 'pose', P: POSES.aim };
    if (!F.fired && T - F.aimT > 0.4) fire(F);
    if (F.fired && T - F.fireT < 0.22) rs = { mode: 'pose', P: POSES.recoil };
    if (F.hitT > 0 && T - F.hitT > 1.1) { F.phase = 'blow'; F.blowT = T; play('win'); }
  } else if (F.phase === 'blow') {
    rs = { mode: 'pose', P: POSES.blow };
    const k = T - F.blowT;
    if (Math.random() < dt * 14 && r.rig.L) { const h = handWorld(r.rig); G.fx.push({ x: h.x + h.dx * 16, y: h.y + h.dy * 16, vx: (Math.random() - 0.5) * 20, vy: -40 - Math.random() * 30, life: 0.8, max: 0.8, color: '#d8d2ffaa', size: 3 }); }
    F.spin = k > 0.55 && k < 0.95 ? ((k - 0.55) / 0.4) * TAU * 2 : 0;
    if (k > 1.15) { F.phase = 'run'; F.facing = 1; F.gunOut = false; F.spin = 0; Voice.say('Get in! Go, go, go!', 'driver'); }
  } else if (F.phase === 'run') {
    rs = { mode: 'run' };
    r.x += 280 * dt; r.phase += (280 * dt) / 30;
    if (r.x >= G.course.escapeX + 78) { F.phase = 'climb'; F.climbT = T; play('climb'); }
  } else { // climb the ladder and lift off
    rs = { mode: 'zip', cableDy: -ZIP_HANG };
    const k = T - F.climbT;
    if (k > 0.45) { F.liftV += 420 * dt; F.lift += F.liftV * dt; }
    r.x = G.course.escapeX + 78 + Math.sin(G.time * 2) * 5;
    r.y = Math.min(b.top, b.top - 4 - F.lift + Math.sin(G.time * 3) * 4) - Math.min(46, k * 110);
    if (k > 2.3) endFinale();
  }
  r.rig.update(dt, rs, r.x, r.y, F.facing);

  // the Hunter, in slow motion
  let hs;
  if (F.hState === 'run') {
    F.hx = Math.min(F.hx + 230 * sdt, r.x - 150);
    hs = { mode: 'run' };
  } else if (F.hState === 'blasted') {
    F.hvy += 1500 * sdt; F.hx += F.hvx * sdt; F.hy += F.hvy * sdt;
    F.hrot = Math.max(-1.3, F.hrot - 4 * sdt);
    if (F.hy >= b.top && F.hvy > 0) {
      F.hy = b.top;
      if (!F.bounced) { F.bounced = true; F.hvy = -240; F.hvx *= 0.45; burst(F.hx, b.top - 4, '#cfc6ee88', 10, 220, 80, 2.5); play('land'); }
      else { F.hState = 'down'; F.hvy = 0; }
    }
    hs = { mode: 'pose', P: POSES.blasted, rot: F.hrot };
  } else {
    F.hx += F.hvx * sdt; F.hvx *= Math.exp(-5 * sdt);
    F.hrot += (-Math.PI / 2 - F.hrot) * (1 - Math.exp(-sdt * 10));
    hs = { mode: 'pose', P: POSES.down, rot: F.hrot };
  }
  r.hrig.update(sdt, hs, F.hx, F.hy, 1);

  // bullet, shock rings, muzzle flash, shell casing, the Hunter's cap
  if (F.bullet) {
    const B = F.bullet;
    B.x += B.vx * sdt; B.ringT += sdt;
    if (B.ringT > 0.012) { B.ringT = 0; F.rings.push({ x: B.x, y: B.y, age: 0 }); }
    if (B.x <= F.hx + 8) {
      F.bullet = null; F.hitT = T;
      F.hState = 'blasted'; F.hvx = -360; F.hvy = -430;
      F.cap = { x: F.hx + 4, y: F.hy - 64, vx: -90, vy: -420, rot: 0, bounces: 0 };
      burst(F.hx + 4, F.hy - 42, '#ffffff', 18, 340, 200, 3); burst(F.hx + 4, F.hy - 42, '#ffd36e', 12, 260, 160, 2.5);
      play('impact'); shake(12);
    }
  }
  for (const g of F.rings) g.age += sdt;
  F.rings = F.rings.filter((g) => g.age < 0.22);
  F.flash = Math.max(0, F.flash - sdt * 14);
  for (const o of [F.casing, F.cap]) {
    if (!o) continue;
    o.vy += 1600 * sdt; o.x += o.vx * sdt; o.y += o.vy * sdt; o.rot += (o === F.cap ? -9 : 22) * sdt;
    const floor = b.top - (o === F.cap ? 3 : 2);
    if (o.y > floor && o.vy > 0) { o.y = floor; if (o.bounces++ < 2) { o.vy *= -0.4; o.vx *= 0.6; } else { o.vy = 0; o.vx *= 0.8; } }
  }

  // time, camera, letterbox
  const slowOn = F.phase === 'turn' || F.phase === 'aim' || (F.phase === 'blow' && T - F.blowT < 0.1);
  const slowTarget = slowOn ? (F.hitT > 0 && T - F.hitT > 0.7 ? 1 : 0.1) : 1;
  G.slow += (slowTarget - G.slow) * (1 - Math.exp(-dt * (slowTarget < G.slow ? 7 : 4)));
  const zt = F.phase === 'turn' || F.phase === 'aim' ? 1.5 : F.phase === 'blow' ? 1.25 : 1.05;
  F.zoom += (zt - F.zoom) * (1 - Math.exp(-dt * 3));
  F.bars += ((F.phase === 'skid' ? 0.4 : 1) - F.bars) * (1 - Math.exp(-dt * 5));
  const midX = F.phase === 'run' || F.phase === 'climb' ? r.x + 40 : (r.x + F.hx) / 2;
  F.fx += (midX - F.fx) * (1 - Math.exp(-dt * 4));
  F.fy += (r.y - 45 - F.fy) * (1 - Math.exp(-dt * 4));
  F.camX += (midX - W * 0.5 - F.camX) * (1 - Math.exp(-dt * 3));
}

function drawFinaleFx(F, camX) {
  const TAU = Math.PI * 2;
  for (const g of F.rings) {
    const a = 1 - g.age / 0.22;
    ctx.strokeStyle = `rgba(230,240,255,${0.55 * a})`; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(g.x - camX, g.y, 2 + g.age * 40, 4 + g.age * 110, 0, 0, TAU); ctx.stroke();
  }
  if (F.bullet) {
    const bx = F.bullet.x - camX, by = F.bullet.y;
    const tg = ctx.createLinearGradient(bx, by, bx + 140, by);
    tg.addColorStop(0, 'rgba(255,230,160,0.9)'); tg.addColorStop(1, 'rgba(255,230,160,0)');
    ctx.fillStyle = tg; ctx.fillRect(bx, by - 1.5, 140, 3);
    const gl = ctx.createRadialGradient(bx, by, 0, bx, by, 18);
    gl.addColorStop(0, 'rgba(255,220,140,0.8)'); gl.addColorStop(1, 'rgba(255,220,140,0)');
    ctx.fillStyle = gl; ctx.fillRect(bx - 18, by - 18, 36, 36);
    ctx.fillStyle = '#fff4d0'; ctx.beginPath(); ctx.ellipse(bx, by, 5, 2.2, 0, 0, TAU); ctx.fill();
  }
  if (F.flash > 0) {
    const x = F.mx - camX, y = F.my, k = F.flash;
    const gl = ctx.createRadialGradient(x, y, 0, x, y, 60 * k);
    gl.addColorStop(0, `rgba(255,240,190,${0.9 * k})`); gl.addColorStop(1, 'rgba(255,170,60,0)');
    ctx.fillStyle = gl; ctx.fillRect(x - 60, y - 60, 120, 120);
    ctx.fillStyle = `rgba(255,250,220,${k})`;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, rad = i % 2 ? 6 : 26 * k; ctx.lineTo(x - Math.abs(Math.cos(a)) * rad * (i % 4 === 0 ? 1.6 : 1), y + Math.sin(a) * rad * 0.6); }
    ctx.closePath(); ctx.fill();
  }
  if (F.casing) {
    const c = F.casing; ctx.save(); ctx.translate(c.x - camX, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = '#e8b84a'; ctx.fillRect(-3, -1.5, 6, 3); ctx.restore();
  }
  if (F.cap) {
    const c = F.cap; ctx.save(); ctx.translate(c.x - camX, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = '#20182f'; ctx.fillRect(-8.5, -3, 17, 5); ctx.fillRect(0, -1, 13, 3); ctx.restore();
  }
}

function endFinale() {
  const F = G.fin;
  if (!F || F.done) return;
  F.done = true;
  G.slow = 1;
  Music.duck(false);
  finishSolo(true);
}

function roundRect(x, y, w, h, rad) {
  ctx.beginPath();
  ctx.moveTo(x + rad, y); ctx.arcTo(x + w, y, x + w, y + h, rad); ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad); ctx.arcTo(x, y, x + w, y, rad); ctx.closePath();
}

function progressOf(r) {
  const C = G.course, lvl = LEVELS[G.levelIdx];
  if (C.escapeX != null) {
    const start = C.chunks[C.chunks.length - 1]?.startX ?? 0;
    const frac = clamp((r.x - start) / (C.escapeX - start), 0, 1);
    return clamp((lvl.chunks + frac) / (lvl.chunks + 1), 0, 1);
  }
  const i = C.chunkIndexAt(r.x), c = C.chunks[i];
  const frac = clamp((r.x - c.startX) / Math.max(1, c.endX - c.startX), 0, 1);
  return clamp((i + frac) / (lvl.chunks + 1), 0, 1);
}

function drawHunterMeter(x, y, r, w = 150) {
  const danger = 1 - clamp(r.hunterDist / HUNTER_MAX, 0, 1);
  ctx.fillStyle = '#0c0820aa'; roundRect(x, y, w, 14, 7); ctx.fill();
  ctx.fillStyle = danger > 0.7 ? COLORS.hunter : danger > 0.45 ? '#ff8a3d' : '#7d6fc0';
  roundRect(x + 2, y + 2, Math.max(10, (w - 4) * danger), 10, 5); ctx.fill();
  ctx.fillStyle = '#e9e3ff'; ctx.font = `600 12px ${FONT}`; ctx.textAlign = 'left';
  ctx.fillText(danger > 0.7 ? 'Hunter is on you' : 'Hunter', x + w + 8, y + 11);
}

function drawHeart(x, y, full) {
  ctx.beginPath();
  ctx.moveTo(x, y + 4); ctx.bezierCurveTo(x, y - 2, x - 9, y - 2, x - 9, y + 4); ctx.bezierCurveTo(x - 9, y + 9, x, y + 13, x, y + 16);
  ctx.bezierCurveTo(x, y + 13, x + 9, y + 9, x + 9, y + 4); ctx.bezierCurveTo(x + 9, y - 2, x, y - 2, x, y + 4);
  if (full) { ctx.fillStyle = COLORS.hunter; ctx.fill(); } else { ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 1.5; ctx.stroke(); }
}

// Right edge for the score: keeps it clear of the HTML pause button in the top-right corner.
const hudRight = () => Math.max(70, 72 / cssScale + 16);
function drawRipples(dt) { // a ring where your finger touched, so every tap visibly lands
  if (!G.ripples?.length) return;
  for (const p of G.ripples) {
    p.t += dt; const k = p.t / 0.45;
    if (k >= 1) continue;
    ctx.strokeStyle = `rgba(${p.c},${0.7 * (1 - k)})`; ctx.lineWidth = 3 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(p.x, p.y, 14 + 46 * k, 0, Math.PI * 2); ctx.stroke();
  }
  G.ripples = G.ripples.filter((p) => p.t < 0.45);
}
function drawHUD() {
  drawRipples(1 / 60);
  const HUD_R = hudRight();
  const lvl = LEVELS[G.levelIdx];
  ctx.textBaseline = 'alphabetic';
  if (G.mode === 'solo') {
    const r = G.runners[0];
    for (let i = 0; i < 3; i++) drawHeart(26 + i * 24, 16, i < r.lives);
    ctx.fillStyle = '#e9e3ff'; ctx.font = `600 13px ${FONT}`; ctx.textAlign = 'left';
    ctx.fillText(`${lvl.name}, level ${G.levelIdx + 1}`, 92, 30);
    drawHunterMeter(16, 44, r, 130);
    // score + cash (right, clear of the pause button)
    ctx.textAlign = 'right'; ctx.font = `900 34px ${DISPLAY}`; ctx.fillStyle = '#fff';
    ctx.fillText(Math.floor(G.score).toString(), W - HUD_R, 40);
    ctx.font = `700 14px ${FONT}`; ctx.fillStyle = COLORS.cash;
    ctx.fillText(`${r.loot} cash bags`, W - HUD_R, 58);
    const Cb = G.combo;
    if (Cb.n > 0) {
      const cx = W - HUD_R, cy = 96;
      ctx.fillStyle = '#0c0820aa'; roundRect(cx - 210, cy - 26, 222, 44, 10); ctx.fill();
      ctx.font = `900 32px ${DISPLAY}`; ctx.fillStyle = Cb.mult >= 3 ? COLORS.sodium : '#fff';
      ctx.fillText(`x${Cb.mult}`, cx, cy);
      ctx.fillStyle = '#0c0820aa'; roundRect(cx - 120, cy + 8, 120, 5, 2.5); ctx.fill();
      ctx.fillStyle = Cb.mult >= 3 ? COLORS.sodium : COLORS.p1; roundRect(cx - 120, cy + 8, Math.max(5, 120 * Cb.t / COMBO_T), 5, 2.5); ctx.fill();
      ctx.font = `700 14px ${FONT}`; ctx.fillStyle = '#e9e3ff';
      ctx.fillText(Cb.labelT > 0 ? Cb.label : `Combo ${Cb.n}`, cx - 50, cy - 4);
    }
    drawProgress(W / 2 - 120, 20, 240, progressOf(r), COLORS.p1);
    // speed readout under the progress bar: grows as the level goes on
    const k = G.course.speed / G.course.baseSpeed;
    ctx.font = `700 12px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillStyle = k > 1.15 ? COLORS.sodium : '#c9c1f0';
    ctx.fillText(`Speed x${k.toFixed(2)}`, W / 2, 46);
    // dash charges + streak (bottom left)
    const bx = 16, by = H - 40;
    ctx.fillStyle = '#0c0820aa'; roundRect(bx, by - 6, 196, 32, 10); ctx.fill();
    ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = r.charges ? COLORS.sodium : '#a79fd0';
    ctx.fillText('Dash', bx + 10, by + 15);
    for (let i = 0; i < MAX_CHARGES; i++) {
      ctx.fillStyle = i < r.charges ? COLORS.sodium : '#ffffff22';
      roundRect(bx + 46 + i * 22, by + 3, 16, 12, 3); ctx.fill();
      if (i === r.charges) { ctx.fillStyle = '#ffb54788'; roundRect(bx + 46 + i * 22, by + 3, Math.max(2, 16 * r.refill / DASH_REFILL), 12, 3); ctx.fill(); }
    }
    ctx.fillStyle = '#e9e3ff'; ctx.font = `600 13px ${FONT}`;
    ctx.fillText(`Streak ${r.streak}`, bx + 122, by + 15);
  } else {
    G.runners.forEach((r, i) => {
      const top = i * (H / 2);
      ctx.fillStyle = r.color; ctx.font = `700 15px ${FONT}`; ctx.textAlign = 'left';
      ctx.fillText(`P${i + 1} ${r.alive ? '♥'.repeat(Math.max(0, r.lives)) : 'OUT'}  ${r.loot} bags`, 12, top + 22);
      drawHunterMeter(12, top + 30, r, 110);
      drawProgress(W / 2 - 100, top + 10, 200, progressOf(r), r.color);
    });
    ctx.fillStyle = '#ffffff55'; ctx.fillRect(0, H / 2 - 1, W, 2);
  }
  // AI status (bottom right)
  ctx.font = `600 12px ${FONT}`; ctx.textAlign = 'right';
  const who = G.aiSource === 'Claude' ? 'Claude' : 'Offline rules';
  const txt = `${who} is steering the Hunter, speed ${G.strategy.hunterSpeed}/10, testing ${({ jump: 'jumps', slide: 'slides', gap: 'gaps', mixed: 'everything' })[G.strategy.focus] || G.strategy.focus}`;
  const tw = ctx.measureText(txt).width + 34;
  ctx.fillStyle = '#0c0820aa'; roundRect(W - tw - 12, H - 34, tw, 24, 8); ctx.fill();
  ctx.fillStyle = G.aiSource === 'Claude' ? COLORS.p1 : COLORS.sodium;
  ctx.beginPath(); ctx.arc(W - tw + 1, H - 22, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e9e3ff'; ctx.fillText(txt, W - 22, H - 18);
  // control hints for the first seconds
  if (G.levelTime < 7 && G.mode === 'solo' && !G.tut) {
    ctx.globalAlpha = 0.75 * clamp(7 - G.levelTime, 0, 1);
    ctx.fillStyle = '#ffffff30'; ctx.fillRect(W * 0.33, 96, 2, H - 160);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `700 17px ${FONT}`;
    ctx.fillText('Tap here to slide', W * 0.165, H - 92);
    ctx.fillText('Tap here to jump', W * 0.665, H - 92);
    ctx.font = `600 13px ${FONT}`; ctx.fillStyle = '#e9e3ffcc';
    ctx.fillText('Swipe right to dash, swipe left to brake', W * 0.5, H - 66);
    ctx.globalAlpha = 1;
  }
}

function drawProgress(x, y, w, frac, color) {
  ctx.fillStyle = '#0c0820aa'; roundRect(x, y, w, 8, 4); ctx.fill();
  ctx.fillStyle = color; roundRect(x, y, Math.max(8, w * frac), 8, 4); ctx.fill();
  ctx.beginPath(); ctx.arc(x + w * frac, y + 4, 6, 0, Math.PI * 2); ctx.fill();
  ctx.font = '15px system-ui'; ctx.textAlign = 'left'; ctx.fillText('🚁', x + w + 6, y + 10);
}

function showToast(text, t = 3, alert = false) { G.toast = { text, t, max: t, alert }; }

function drawTip() {
  const b = G.tipBanner;
  if (!b || G.mode !== 'solo') return;
  ctx.globalAlpha = clamp(b.t, 0, 1);
  ctx.font = `600 15px ${FONT}`; ctx.textAlign = 'left';
  const text = `💡 ${b.text}`;
  const tw = Math.min(W - 40, ctx.measureText(text).width + 24);
  ctx.fillStyle = '#0b2a1cee'; roundRect(W / 2 - tw / 2, 120, tw, 28, 8); ctx.fill();
  ctx.strokeStyle = COLORS.cash; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = '#d9ffe9'; ctx.textAlign = 'center';
  ctx.fillText(text, W / 2, 139, W - 60);
  ctx.globalAlpha = 1;
}

function drawToast() {
  if (!G.toast) return;
  const { text, t, max, alert } = G.toast;
  const a = clamp(Math.min(t, max - t + 0.2) * 3, 0, 1);
  ctx.globalAlpha = a;
  ctx.font = `700 18px ${FONT}`;
  const tw = Math.min(W - 60, ctx.measureText(text).width + 30);
  const y = G.mode === 'solo' ? 78 : H / 2 - 18;
  ctx.fillStyle = alert ? '#5a0f22ee' : '#1a1238ee';
  roundRect(W / 2 - tw / 2, y, tw, 36, 8); ctx.fill();
  ctx.strokeStyle = alert ? COLORS.hunter : '#ff8fa388'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  ctx.fillText(text, W / 2, y + 24, W - 80);
  ctx.globalAlpha = 1;
}

function drawFinaleOverlay(F) {
  const slowAmt = clamp((1 - G.slow) / 0.9, 0, 1);
  if (slowAmt > 0) { ctx.fillStyle = `rgba(36,16,76,${0.24 * slowAmt})`; ctx.fillRect(0, 0, W, H); }
  const bh = 62 * F.bars;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, bh); ctx.fillRect(0, H - bh, W, bh);
  ctx.textBaseline = 'middle';
  if (F.t > 0.6 && !F.done) {
    ctx.globalAlpha = 0.55 * F.bars; ctx.fillStyle = '#fff'; ctx.font = `600 13px ${FONT}`; ctx.textAlign = 'right';
    ctx.fillText('Tap to skip', W - 24, bh / 2);
  }
  if (F.phase === 'blow' || F.phase === 'run' || F.phase === 'climb') {
    const k = clamp((F.t - F.blowT) * 3, 0, 1);
    ctx.globalAlpha = k; ctx.textAlign = 'left';
    ctx.font = `900 34px ${DISPLAY}`; ctx.fillStyle = COLORS.sodium;
    ctx.fillText(`${LEVELS[G.levelIdx].name} cleared`, 28 - (1 - k) * 30, H - bh / 2 + 2);
  }
  ctx.globalAlpha = 1; ctx.textBaseline = 'alphabetic';
}

function render() {
  ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  if (!G.course) {
    G.atm = atmosphere(0.1);
    drawSky(ctx, G.time * 80, 0, W, 0, G.time, 0, G.atm);
  } else if (G.mode === 'solo') {
    drawLane(G.runners[0], 0, H);
  } else {
    drawLane(G.runners[0], 0, H / 2, 120);
    drawLane(G.runners[1], H / 2, H / 2, 120);
  }
  if (G.atm) drawLightGrade(ctx, W, G.atm);
  if (G.atm && G.time - (G.ambT || 0) > 0.5) { // outdoor ambience follows the sky
    G.ambT = G.time; const a = G.atm;
    Ambience.start();
    Ambience.set({ wind: 0.35 + 0.45 * a.rain + 0.2 * (1 - a.sun), rain: a.rain, city: 0.55 - 0.25 * a.rain, birds: a.sun > 0.5 ? (a.T > 0.95 ? 1 : 0.45) : 0, horns: (1 - a.sun) * (1 - a.rain) });
    Ambience.tick();
  }
  if (G.screen === 'play' && !G.demo && G.atm) { // announce the change of sky as the night goes on
    const SKY_LINES = { Evening: 'Night is falling', Night: 'Dead of night', Storm: 'Storm rolling in', 'Before dawn': 'The rain is easing', Dawn: 'Dawn is breaking', Morning: 'Sunrise. Almost there!' };
    if (G.skyName && G.atm.name !== G.skyName && SKY_LINES[G.atm.name]) { const r0 = G.runners[0]; floatText(r0.x + 120, r0.y - 170, SKY_LINES[G.atm.name], '#ffe3b8', true); }
    G.skyName = G.atm.name;
  } else if (G.screen !== 'play') G.skyName = null;
  drawVignette(ctx, W, 0.5);
  if (G.fin) drawFinaleOverlay(G.fin);
  else drawCineOverlay();
  if (G.course && !G.demo && G.screen !== 'menu' && !G.fin) {
    drawHUD();
    drawTutorial();
    if (!G.tut?.active) { drawToast(); drawTip(); }
  }
  if (G.course && !G.demo && G.mode === 'solo' && ['play', 'countdown'].includes(G.screen)) {
    const danger = 1 - clamp(G.runners[0].hunterDist / HUNTER_MAX, 0, 1);
    if (danger > 0.55) { // the Hunter is close: red pulse at the edges
      const a = (danger - 0.55) * 1.4 * (0.6 + 0.4 * Math.sin(G.time * 10));
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
      g.addColorStop(0, 'rgba(255,59,92,0)'); g.addColorStop(1, `rgba(255,59,92,${a})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  }
  if (G.screen === 'countdown') {
    const n = Math.ceil(G.countT), f = G.countT - Math.floor(G.countT);
    ctx.fillStyle = '#130e2e66'; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(W / 2, H / 2 + 10); const sc = 1 + f * 0.35; ctx.scale(sc, sc);
    ctx.globalAlpha = clamp(f * 2, 0, 1);
    ctx.font = `900 120px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 8; ctx.strokeStyle = COLORS.ink; ctx.strokeText(String(n), 0, 0);
    ctx.fillStyle = COLORS.sodium; ctx.fillText(String(n), 0, 0);
    ctx.restore(); ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;
  }
  if (G.flash > 0) {
    ctx.fillStyle = `rgba(255,40,80,${G.flash * 0.6})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (G.screen === 'play') {
    G.bullet = Math.max(0, G.bullet - dt);
    if (G.counter) { G.counter.t -= dt; if (G.counter.t <= 0) { G.counter = null; G.counterReady = G.levelTime + 8; } }
    const tgt = G.bullet > 0 ? G.bulletSlow : 1;
    G.slow += (tgt - G.slow) * (1 - Math.exp(-dt * (tgt < G.slow ? 12 : 6)));
    G.cine += ((G.bullet > 0 ? 1 : 0) - G.cine) * (1 - Math.exp(-dt * 7));
  }
  const stop = (G.hitstop || 0) > 0; if (stop) G.hitstop -= dt;   // a few frames of freeze on a smash sells the hit
  const sdt = G.screen === 'finale' || G.screen === 'play' ? dt * (G.slow ?? 1) * (stop ? 0.08 : 1) : dt;
  G.time += sdt;
  G.flash = Math.max(0, G.flash - dt);
  G.bolt = Math.max(0, (G.bolt || 0) - dt * 2.2);
  if (G.screen === 'play' && (G.atm?.rain || 0) > 0.6 && Math.random() < dt * 0.07) { G.bolt = 1; setTimeout(() => play('thunder'), 350); }
  if (G.toast) { G.toast.t -= dt; if (G.toast.t <= 0) G.toast = null; }
  if (G.tipBanner && G.screen === 'play') { G.tipBanner.t -= dt; if (G.tipBanner.t <= 0) G.tipBanner = null; }
  updateFx(sdt);
  if (G.screen === 'finale') updateFinale(dt);
  else if (G.screen === 'play') {
    if (G.tut?.active) { G.tut.active.t += dt; G.tut.active.wrong = Math.max(0, G.tut.active.wrong - dt); }
    else {
      update(sdt / 2); update(sdt / 2);
      if (G.tut) { const r0 = G.runners[0]; r0.hunterDist = Math.max(r0.hunterDist, 150); tutTrigger(r0); }
    }
  }
  else if (G.screen === 'menu' && G.demo && G.course) { autopilot(G.runners[0]); update(dt / 2); update(dt / 2); }
  if (TEST_BOT && G.screen === 'play' && !G.tut?.active && G.runners[0]) autopilot(G.runners[0]);
  else if (G.screen === 'countdown') {
    for (const r of G.runners) animate(r, dt);   // stand ready (the rig needs a pose before the first frame of play)
    const before = Math.ceil(G.countT);
    G.countT -= dt;
    if (G.countT <= 0) { G.screen = 'play'; play('count', true); }
    else if (Math.ceil(G.countT) !== before) play('count', false);
  }
  else if (G.screen === 'ending') { for (const r of G.runners) animate(r, dt); }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------------------------------------------------------------- UI wiring
function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }
function hideAll() { ['menu', 'intro', 'pause', 'result', 'howtoSheet'].forEach(hide); }

function setButtons(list) {
  const box = $('resultButtons');
  box.innerHTML = '';
  for (const [label, cls, fn] of list) {
    const b = document.createElement('button');
    b.className = `btn ${cls}`;
    b.textContent = label;
    b.onclick = fn;
    box.appendChild(b);
  }
}

const LEVEL_BLURB = ['Sunset, domes and kites', 'Night, glass skyscrapers', 'Rain, containers, the sea'];
function refreshMenu() {
  $('bestScore').textContent = store.get('rg_best', 0);
  const unlocked = store.get('rg_unlocked', 0);
  const bests = store.get('rg_best_levels', {});
  chosenLevel = Math.min(chosenLevel, unlocked);
  document.querySelectorAll('.lvl').forEach((c) => {
    const i = Number(c.dataset.level);
    c.disabled = i > unlocked;
    c.setAttribute('aria-checked', String(i === chosenLevel));
    c.querySelector('small').textContent = i > unlocked ? `🔒 Clear level ${i} to unlock` : bests[i] ? `${LEVEL_BLURB[i]} · Best ${bests[i]}` : LEVEL_BLURB[i];
  });
  syncAudioButtons();
}

function syncAudioButtons() {
  document.querySelectorAll('[data-toggle]').forEach((b) => b.setAttribute('aria-pressed', String(!!settings[b.dataset.toggle])));
}
function toggleSetting(key) {
  setSetting(key, !settings[key]);
  syncAudioButtons();
  if (key === 'voice' && settings.voice) Voice.say('Radio on.', 'driver');
  Sfx.ui();
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function renderBrainLog() {
  const box = $('brainLog');
  if (!G.brain.length) { box.innerHTML = '<p class="meta">The Hunter has not made a decision yet. Run the first section.</p>'; return; }
  const who = (e) => (e.source === 'claude' ? `Claude (${esc(e.model)})` : e.source === 'fallback' ? 'Rule-based fallback' : 'Offline, on this device');
  box.innerHTML = G.brain.map((e) => `
    <div class="entry ${e.source === 'claude' ? '' : 'off'}">
      <div class="head">Section ${e.idx}<span>${who(e)}${e.ms != null ? `, ${e.ms} ms` : ''}</span></div>
      <div class="meta">Mistakes seen: <b>${esc(e.situations.join(', ') || 'none')}</b></div>
      <div class="meta">Looked up: sections <b>${esc((e.retrieved.sections || []).join(', '))}</b>, tips <b>${esc((e.retrieved.tips || []).join(', ') || 'none')}</b></div>
      <div class="meta">Decided: section <b>${esc(e.sectionId)}</b>, testing <b>${esc(e.focus)}</b>, Hunter speed <b>${e.hunterSpeed}/10</b></div>
      <div class="say">“${esc(e.taunt)}”</div>
      ${e.tip ? `<div class="tipline">Tip: ${esc(e.tip)}</div>` : ''}
      ${e.reasoning ? `<div class="meta">Why: ${esc(e.reasoning)}</div>` : ''}
      <div class="meta">Validator: ${e.errors.length ? `${e.errors.length} field(s) replaced. ${esc(e.errors.slice(0, 2).join('; '))}` : 'passed'}</div>
      ${e.note ? `<div class="meta">Note: ${esc(e.note)}</div>` : ''}
    </div>`).join('');
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-action],[data-level],[data-toggle]');
  if (!t) return;
  unlock();
  if (G.screen === 'menu' && Music.mode === 'off') Music.play('menu');
  if (t.dataset.toggle) { toggleSetting(t.dataset.toggle); return; }
  if (t.dataset.level != null) { chosenLevel = Number(t.dataset.level); Sfx.select(); refreshMenu(); if (G.demo) G.levelIdx = chosenLevel; return; }
  const a = t.dataset.action;
  Sfx.ui();
  if (a === 'howto') { show('howtoSheet'); return; }
  if (a === 'closeHowto') { hide('howtoSheet'); return; }
  if (a === 'replayTutorial') { localStorage.removeItem('rg_tut_done'); hide('howtoSheet'); return; }
  if (a === 'solo') startGame('solo', chosenLevel);
  else if (a === 'duo' && FEATURES.duo) startGame('duo', chosenLevel);
  else if (a === 'resume') resume();
  else if (a === 'restart') { G.score = G.levelStartScore; if (G.mode === 'solo') G.lives = Math.max(G.lives, 1); startLevel(G.levelIdx); }
  else if (a === 'menu') toMenu();
});
$('startBtn').addEventListener('click', beginPlay);
$('pauseBtn').addEventListener('click', pause);
$('rotateOk').addEventListener('click', () => document.body.classList.add('rotate-ok'));

try { localStorage.removeItem('rg_history'); } catch { /* old builds saved run history; the MVP does not */ }

// Level board: a tiny scene of each world.
const WORLD_ART = [
  // Old City Bazaar: sunset, domes, a minaret, a kite
  `<defs><linearGradient id="sk0" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a1f5a"/><stop offset=".6" stop-color="#c4567a"/><stop offset="1" stop-color="#ffb070"/></linearGradient></defs>
   <rect width="120" height="64" fill="url(#sk0)"/><circle cx="34" cy="40" r="9" fill="#ffd08a"/>
   <path d="M88 10l5 6-5 6-5-6z" fill="#ffc23a"/><path d="M88 22q-4 10-12 20" stroke="#fff" stroke-width=".5" fill="none" opacity=".6"/>
   <g fill="#3a1d3c"><rect x="0" y="44" width="26" height="20"/><path d="M6 44q7-16 14 0z"/><rect x="12" y="30" width="2" height="6"/>
   <rect x="28" y="48" width="22" height="16"/><rect x="52" y="22" width="5" height="42"/><circle cx="54.5" cy="22" r="3.5"/>
   <rect x="60" y="42" width="30" height="22"/><path d="M64 42q11-20 22 0z"/><rect x="92" y="46" width="28" height="18"/></g>
   <g fill="#ffd27a" opacity=".8"><rect x="4" y="52" width="3" height="4" rx="1.5"/><rect x="66" y="50" width="3" height="4" rx="1.5"/><rect x="98" y="52" width="3" height="4" rx="1.5"/><rect x="34" y="54" width="3" height="4" rx="1.5"/></g>`,
  // Glass Tower District: tall glass towers at night, lit floors, LED strip
  `<defs><linearGradient id="sk1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050c22"/><stop offset="1" stop-color="#1f4a80"/></linearGradient>
   <linearGradient id="gl1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2f6aa0"/><stop offset="1" stop-color="#0f2b47"/></linearGradient></defs>
   <rect width="120" height="64" fill="url(#sk1)"/><circle cx="98" cy="12" r="5" fill="#e6f4ff" opacity=".9"/>
   <g fill="url(#gl1)"><rect x="6" y="14" width="18" height="50"/><rect x="28" y="4" width="16" height="60"/><rect x="48" y="20" width="22" height="44"/><rect x="74" y="10" width="16" height="54"/><rect x="94" y="26" width="22" height="38"/></g>
   <rect x="35.5" y="0" width="1" height="5" fill="#9fd8ff"/><circle cx="36" cy="0.8" r="1.2" fill="#ff4a5a"/>
   <g fill="#c4f4ff" opacity=".55"><rect x="7" y="22" width="16" height="1.5"/><rect x="7" y="34" width="16" height="1.5"/><rect x="29" y="16" width="14" height="1.5"/><rect x="29" y="40" width="14" height="1.5"/><rect x="49" y="30" width="20" height="1.5"/><rect x="75" y="24" width="14" height="1.5"/><rect x="95" y="36" width="20" height="1.5"/></g>
   <rect x="88" y="10" width="1.5" height="54" fill="#ff6ad5" opacity=".8"/>`,
  // Storm Harbour: storm sky, sea, a crane, stacked containers, lighthouse beam
  `<defs><linearGradient id="sk2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#140818"/><stop offset="1" stop-color="#5a2a4a"/></linearGradient></defs>
   <rect width="120" height="64" fill="url(#sk2)"/><path d="M18 32L90 22 90 34z" fill="#ffe6a8" opacity=".25"/>
   <rect x="0" y="40" width="120" height="24" fill="#16304a"/><rect x="14" y="26" width="3" height="14" fill="#1e1c2b"/><rect x="13" y="24" width="5" height="3" fill="#ffe6a8"/>
   <g stroke="#1a1a26" stroke-width="2" fill="none"><path d="M64 64L68 18M84 64L80 18M66 18h40M74 18V10"/></g><rect x="40" y="16" width="70" height="3" fill="#1a1a26"/>
   <g><rect x="2" y="52" width="26" height="12" fill="#9a3328"/><rect x="30" y="52" width="26" height="12" fill="#1f5486"/><rect x="10" y="40" width="26" height="12" fill="#bd6a23"/><rect x="58" y="52" width="26" height="12" fill="#2f7044"/><rect x="86" y="46" width="34" height="18" fill="#b8982a"/></g>
   <g stroke="#cfd6ff" stroke-width=".6" opacity=".5"><path d="M20 2l-3 7M50 4l-3 7M80 2l-3 7M108 6l-3 7M35 12l-3 7M95 16l-3 7"/></g>`,
];
document.querySelectorAll('[data-sky]').forEach((el) => {
  const i = Number(el.dataset.sky);
  el.innerHTML = `<svg viewBox="0 0 120 64" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${WORLD_ART[i] || WORLD_ART[0]}</svg>`;
});

// Hunter radio ticker on the home screen: types out one line at a time.
const TICKER = [
  'Every rooftop in this city is mine.',
  'I have studied how you run, thief.',
  'Jump early, slide late. I will notice.',
  'Your helicopter is waiting. So am I.',
  'Three lives. I only need to take them once each.',
];
(function ticker() {
  const el = $('tickerText');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let line = 0, ch = 0, hold = 0;
  setInterval(() => {
    if (G.screen !== 'menu') return;
    const text = TICKER[line];
    if (reduce) { el.textContent = text; if (++hold > 80) { hold = 0; line = (line + 1) % TICKER.length; } return; }
    if (ch < text.length) { el.textContent = text.slice(0, ++ch); return; }
    if (++hold > 60) { hold = 0; ch = 0; line = (line + 1) % TICKER.length; }
  }, 55);
}());

// First touch anywhere turns the sound on (browsers block audio until then).
addEventListener('pointerdown', () => { unlock(); if (G.screen === 'menu' && Music.mode === 'off') Music.play('menu'); }, { once: true });

startDemo();
refreshMenu();

// Debug hook for testing in the browser console.
window.__rg = { G, act, render };

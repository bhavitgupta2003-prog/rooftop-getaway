// Rooftop Getaway — game engine (plain canvas, no libraries).
import { Sfx, Music, Voice, Ambience, Heli, settings, setSetting, unlock } from './audio.js';
import { POSES } from './figure.js';
import { Rig, drawRig, drawJoints, cloneL, handWorld } from './rig.js';
import { THEMES, worldOf, obstacleActive, smashLook, drawSky, drawGaps, drawBuildingDepth, drawBuilding, drawObstacle, drawLoot, drawHelicopter, drawWeather, drawForeground, drawVignette, atmosphere, timeOfDay, drawLightGrade } from './world.js';
import { retrieveChunks, sectionById } from '../shared/library.js';
import { retrieveTips, situationsFrom } from '../shared/tips.js';
import { missionById, missionText, progressOf as missionProgress, ruleMissions } from '../shared/missions.js';
import { repairChunk, maxGap, PHYS, OBSTACLE_TYPES } from '../shared/validate.js';
import { Room, cleanCode } from './net.js';
import { SHOP, OUTFITS as SHOP_OUTFITS, perksFrom, gearOf, nextCost, itemById } from '../shared/shop.js';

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
const COLORS = { p1: '#8be9ff', p2: '#ffa94d', hunter: '#ff3b5c', sodium: '#ffb547', cash: '#5be3a1', ink: '#0f0d12' };
// Each racer's colour and hoodie, by seat in the race (seat 0 is you, or the room's host).
const SLOTS = [{ color: '#8be9ff', outfit: 'runner' }, { color: '#ffa94d', outfit: 'p2' }, { color: '#6be38a', outfit: 'p3' }, { color: '#e48bff', outfit: 'p4' }];
// Bot rivals: how early they react to a hurdle, how often they fumble one, and how keen they are to dash.
const BOT_LEVELS = {
  easy: { name: 'Rookie', blurb: 'Misses some hurdles. Good for a warm-up.', look: 80, lookVar: 26, miss: 0.16, dash: 0, flip: 0.2 },
  normal: { name: 'Pro', blurb: 'Clean runner. Dashes when the Hunter gets close.', look: 90, lookVar: 12, miss: 0.05, dash: 0.5, flip: 0.45 },
  hard: { name: 'Legend', blurb: 'Almost never slips and smashes through crates.', look: 95, lookVar: 4, miss: 0.01, dash: 1, flip: 0.7 },
};
const ordinal = (n) => ['1st', '2nd', '3rd', '4th'][n - 1] || `${n}th`;
const FONT = '"Barlow Semi Condensed", system-ui, sans-serif';
const GAMEFONT = '"Lilita One", "Barlow Semi Condensed", Impact, sans-serif'; // chunky game lettering for callouts and buttons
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
const AI_CLIENT_TIMEOUT_MS = 5500; // server gives the AI model 4 s; this adds room for the network
const BASE_HUNTER_SPEED = [3, 5, 7];
// Hunter speed 1-10 (chosen by the AI) -> how hard the Hunter presses in the simulation.
const aggressionOf = (speed) => 0.1 + (clamp(speed, 1, 10) - 1) * 0.09;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
// 3D view: a WebGL canvas under the 2D one (src/three/view3d.js). The 2D canvas keeps the HUD and
// text on top. Loaded on demand, and the game falls back to the flat 2D drawing if WebGL is missing.
const canvas3d = document.getElementById('game3d');
let view3d = null, view3dFailed = false;
if (settings.view3d == null) settings.view3d = true; // 3D is on unless you switch it off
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
  canvas3d.style.width = canvas.style.width; canvas3d.style.height = canvas.style.height;
  view3d?.resize(Math.round(W * cssScale), Math.round(H * cssScale));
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
const play = (name, ...args) => { if (!G.demo && !G.quiet) Sfx[name]?.(...args); };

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
  if (G.demo || G.quiet || Voice.speaking || G.time - lastLine < 5) return;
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
  return { hits: { crate: 0, barrier: 0, sign: 0, gap: 0 }, recent: { crate: 0, barrier: 0, sign: 0, gap: 0 }, jumps: 0, leadSum: 0, leadN: 0, slides: 0, dashes: 0, brakes: 0, cleanClears: 0, bestStreak: 0, perfects: 0, closeCalls: 0, tricks: 0, rolls: 0, style: 0, zips: 0, heroLeaps: 0, counters: 0, loot: 0, lootMissed: 0, catches: 0, falls: 0, smashes: 0, clearedSlide: 0, clearedJump: 0 };
}

function newRunner(i, color, lives) {
  return {
    i, color, outfit: SLOTS[i]?.outfit || 'runner', name: `P${i + 1}`, x: 80, y: 410, vy: 0, onGround: true, coyote: 0, jumpBuf: 0, slideT: 0, slideQueued: false,
    stumbleT: 0, invulnT: 0, freezeT: 0, hunterDist: HUNTER_START, lives, alive: true, finished: false,
    hit: new Set(), taken: new Set(), passed: new Set(), loot: 0, phase: 0, wallT: 0,
    dashT: 0, brakeT: 0, brakeHeld: false, charges: 2, refill: 0, streak: 0, trail: [], perfectId: null, inDanger: false,
    rig: new Rig(), hrig: new Rig(), hPrevY: null, hVy: 0, hAirT: 0, path: [], jumpKind: 'jump', airT: 0, airPhase: 0,
    flipT: -1, flips: 0, rollT: 0, landT: 0, climb: null, demoFlip: false,
    zip: null, lastRoof: null, hero: false, heroArm: false, kickT: 0, knockV: 0, hStunT: 0,
    maxCharges: MAX_CHARGES, refillT: DASH_REFILL, magnet: 0, magnetUp: 0, shield: 0, // shop upgrades (solo only)
  };
}

// ---------------------------------------------------------------- AI hunter (client side)
// true when a real AI model (not the rule-based backup) made the last decision
function aiLive() { return !!G.aiSource && !['Offline brain', '…'].includes(G.aiSource); }

function statSummary() {
  const s = G.stats;
  const out = {
    hits: { ...s.hits }, recentHits: { ...s.recent }, jumps: s.jumps,
    avgJumpLead: s.leadN ? Math.round(s.leadSum / s.leadN) : null,
    slides: s.slides, loot: s.loot, lootMissed: s.lootMissed, catches: s.catches,
    livesLeft: G.mode === 'duo' ? Math.min(...G.runners.map((r) => r.lives)) : me().lives,
    gear: G.mode === 'solo' ? gearOf(shopState().upg) : 0, // shop upgrades: the Hunter chases a better-equipped player harder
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
  G.aiSource = data.source === 'ai' || data.source === 'claude' ? (data.ai || 'AI') : 'Offline brain';
  G.lastTaunt = data.taunt || 'Keep running. I am right behind you.';
  G.lastTip = data.tip || item.tip || '';
  if (G.mode === 'online' && room?.isHost) room.broadcast({ t: 'ai', rid: G.net.rid, strategy: G.strategy, src: G.aiSource, taunt: G.lastTaunt, tip: G.lastTip });
  G.lastMemory = data.memoryNote || '';
  G.brain.unshift({
    idx, source: data.source, model: data.model, ai: data.ai, reasoning: data.reasoning || '', ms: data.ms,
    sectionId: item.id, retrieved: data.retrieved || { sections: [item.id], tips: [] },
    focus: G.strategy.focus, hunterSpeed: hs, taunt: G.lastTaunt, tip: G.lastTip,
    situations: data.profile?.situations || [], errors: data.validator?.errors || [], note: data.note,
  });
  G.brain = G.brain.slice(0, 8);
  if (G.screen === 'play') {
    Voice.say(G.lastTaunt, 'hunter');
    if (G.lastTip && G.lastTip !== G.spokenTip) { G.spokenTip = G.lastTip; Voice.say(G.lastTip, 'driver'); }
    if (G.lastTip) G.tipBanner = { text: G.lastTip, t: 7 };
  }
  return data;
}

// Home-screen attract mode: an endless chase played by an autopilot. No AI calls, no scoring.
let chosenLevel = 0; // the level picked on the home screen; the menu backdrop shows its world
let room = null;     // online room (net.js), while you are in one
let lobby = null;    // { code, level, players: [{ id, name }], racing }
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

// Plays a runner on its own: the home-screen demo, and the bot you race. Each hurdle gets one
// decision (how early to react, whether to fumble it, whether to dash through a crate), so a
// weaker bot makes believable, human-looking mistakes instead of random twitches.
const DEMO_BOT = { look: 95, lookVar: 0, miss: 0, dash: 0, flip: 0.6 };
function autopilot(r) {
  const B = r.bot || DEMO_BOT, p = r.i;
  if (!r.alive || r.finished) return;
  if (!r.onGround) {
    // show off: flip on some normal jumps
    if (!r.demoFlip && r.vy > -500 && r.vy < 0 && !r.climb && r.jumpKind !== 'vault') { r.demoFlip = true; if (Math.random() < B.flip) act(p, 'jump'); }
    return;
  }
  const C = G.course, roof = C.roofAt(r.x);
  if (!roof) return;
  r.plans ??= new Map();
  for (const o of roof.obs) {
    const d = o.x - r.x;
    if (d <= 0 || o.broken) continue;
    let plan = r.plans.get(o.id);
    if (!plan) {
      plan = { at: B.look - Math.random() * B.lookVar, miss: Math.random() < B.miss, smash: o.type === 'crate' && Math.random() < B.dash };
      r.plans.set(o.id, plan);
      if (r.plans.size > 80) r.plans.delete(r.plans.keys().next().value);
    }
    if (plan.smash && r.dashT > 0) return;                                          // dashing through it
    if (plan.smash && r.charges > 0 && d < plan.at + 70) { act(p, 'dash'); return; }
    if (d < plan.at) { if (!plan.miss) act(p, o.type === 'sign' ? 'slide' : 'jump'); return; }
  }
  const next = C.buildings[C.buildings.indexOf(roof) + 1];
  const edge = roof.x + roof.w - r.x;
  if (next && edge > 0 && edge < 30 && (next.x > roof.x + roof.w + 4 || next.top < roof.top - 4)) act(p, 'jump');
  else if (r.charges > 0 && r.hunterDist < 110 && r.dashT <= 0 && (B === DEMO_BOT || Math.random() < B.dash)) act(p, 'dash');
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
  if (isGuest()) { // online guest: build exactly what the host built, in the same order and at the same speed
    for (const it of G.queue.splice(0)) {
      const s = C.speed; C.speed = it.speed;
      if (it.finale) C.addFinale();
      else { C.addChunk(it.chunk, { index: it.index, source: it.source }); G.chunksAdded++; }
      C.speed = s;
    }
    return;
  }
  // online host: send every piece to the others as it is added (the gap check uses the current speed)
  const share = G.mode === 'online' ? (m) => room?.broadcast({ t: 'chunk', rid: G.net.rid, speed: C.speed, ...m }) : () => {};
  const ahead = G.mode === 'online' ? 3600 : 2600;
  while (!C.finished && C.endX - lead < ahead) {
    if (G.chunksAdded < lvl.chunks) {
      let item = G.queue.shift();
      if (!item) { item = localItem('AI section not ready in time'); G.usedIds.push(item.id); }
      share({ chunk: item.chunk, index: G.chunksAdded + 1, source: item.source });
      C.addChunk(item.chunk, { index: G.chunksAdded + 1, source: item.source });
      G.chunksAdded++;
      requestChunk();
    } else {
      share({ finale: true });
      C.addFinale();
    }
  }
}

// ---------------------------------------------------------------- flow
function startGame(mode, levelIdx) {
  G.demo = false;
  G.camRX = RX;
  G.mode = mode;
  if (mode !== 'online') G.me = 0;
  G.score = 0;
  G.lives = mode === 'solo' ? startingLives() : 3;
  startLevel(levelIdx);
}

function startLevel(i) {
  Heli.stop(0.2);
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
  G.livesAtStart = G.mode === 'solo' ? G.lives : 3;
  G.demo = false; G.camRX = RX; G.fx = []; G.floats = []; G.shake = 0;
  G.combo = { n: 0, mult: 1, t: 0, best: 1 }; G.bullet = 0; G.cine = 0; G.slow = 1; G.counter = null; G.counterReady = 4; G.lastHero = -99;
  G.strategy = { hunterSpeed: BASE_HUNTER_SPEED[i], aggression: aggressionOf(BASE_HUNTER_SPEED[i]), focus: 'mixed' };
  G.tipBanner = null; G.callout = null;
  G.course = new Course(lvl.speed);
  const intro = G.mode === 'online' ? G.net.intro : repairChunk(retrieveChunks({ focus: 'intro', k: 1 })[0], lvl.speed).chunk;
  G.course.addChunk(intro, { index: 0, source: 'library' });
  G.runners = makeRunners();
  for (const r of G.runners) r.y = G.course.roofAt(r.x).top;
  G.fin = null; G.slow = 1; G.order = []; G.spectate = false; G.announce = null;
  const btn = $('startBtn');
  btn.textContent = 'Run';
  if (G.mode === 'online') { onlineIntro(i); return; }

  G.screen = 'intro';
  hideAll();
  $('introKicker').textContent = G.mode === 'duo' ? `2 players · Stage ${i + 1}` : G.mode === 'bot' ? `Vs ${G.runners[1].name} · Stage ${i + 1}` : `Stage ${i + 1} of 3`;
  $('introTitle').textContent = lvl.name;
  $('introWorld').textContent = lvl.tag;
  document.body.dataset.world = ['bazaar', 'glass', 'harbour'][i] || 'bazaar';
  $('introTaunt').textContent = 'The Hunter is studying how you run…';
  renderIntroMissions(G.mode === 'solo' ? i + 1 : 0);
  $('introMemory').textContent = '';
  $('introTip').textContent = '';
  $('introSource').textContent = 'thinking';
  $('introSource').className = 'badge';
  btn.disabled = true; btn.textContent = 'Get ready…';
  show('intro');
  const token = G.token;
  const enable = () => { if (token === G.token) { btn.disabled = false; btn.textContent = 'Run'; } };
  setTimeout(enable, 4000);
  requestChunk().then(() => {
    if (token !== G.token) return;
    $('introTaunt').textContent = `“${G.lastTaunt}”`;
    $('introMemory').textContent = G.lastMemory;
    $('introTip').textContent = G.lastTip ? `💡 Tip: ${G.lastTip}` : '';
    if (G.screen === 'intro') Voice.say(G.lastTaunt, 'hunter');
    $('introSource').textContent = aiLive() ? G.aiSource : 'Offline rules';
    $('introSource').className = aiLive() ? 'badge' : 'badge off';
    enable();
  });
}

const me = () => G.runners[G.me || 0];
const isGuest = () => G.mode === 'online' && !room?.isHost;

// ---------------------------------------------------------------- shop (shared/shop.js)
// Cash buys permanent upgrades, extra lives and outfits. Upgrades work in solo runs only, so races stay fair.
const SHOP_KEY = 'rg_shop';
function shopState() {
  const s = store.get(SHOP_KEY, {});
  return { upg: { ...(s.upg || {}) }, lives: s.lives || 0, outfits: s.outfits?.length ? s.outfits : ['runner'], equip: s.equip || 'runner' };
}
const saveShop = (s) => store.set(SHOP_KEY, s);
const totalStars = () => Object.values(store.get('rg_stars', {})).reduce((a, b) => a + b, 0);
// Lives for a new solo run: 3, or 4 when an extra life is in the bag (used up here).
function startingLives() {
  const s = shopState();
  if (s.lives > 0) { s.lives--; saveShop(s); G.usedExtraLife = true; return 4; }
  G.usedExtraLife = false; return 3;
}
function equipRunner(r) {
  const s = shopState(), p = perksFrom(s.upg);
  Object.assign(r, { maxCharges: p.maxCharges, refillT: p.refill, magnet: p.magnet, magnetUp: p.magnetUp, shield: p.shield });
  r.charges = Math.min(r.charges, r.maxCharges);
  if (SHOP_OUTFITS.some((o) => o.id === s.equip) && s.outfits.includes(s.equip)) r.outfit = s.equip;
  return r;
}

function makeRunners() {
  if (G.mode === 'solo') return [equipRunner(newRunner(0, COLORS.p1, G.lives))];
  if (G.mode === 'duo') { const rs = [newRunner(0, COLORS.p1, 3), newRunner(1, COLORS.p2, 3)]; rs[1].x = 60; return rs; }
  if (G.mode === 'bot') {
    const you = newRunner(0, COLORS.p1, 3), bot = newRunner(1, '#c9d2e6', 3);
    you.name = 'You';
    bot.bot = BOT_LEVELS[G.botLevel] || BOT_LEVELS.normal; bot.name = `${bot.bot.name} bot`; bot.outfit = 'bot';
    bot.stats = newStats(); bot.x = 60;
    return [you, bot];
  }
  // online: one runner per player in seat order. Only yours is simulated here; the others follow the network.
  return G.net.players.map((pl, k) => {
    const r = newRunner(k, SLOTS[k].color, 3);
    r.name = pl.name; r.x = 80 - k * 18;
    if (k !== G.me) r.remote = true;
    return r;
  });
}

// Runs a bot's step without touching your sound, screen shake, pop-ups or the stats the AI reads.
function simAs(r, fn) {
  const q = G.quiet, s = G.stats;
  G.quiet = true; G.stats = r.stats;
  try { fn(); } finally { G.quiet = q; G.stats = s; }
}

// Leaderboard: finished first (in finishing order), then still running by distance, then caught, then left.
function standings() {
  const key = (r) => {
    const k = G.order.findIndex((o) => o.s === r.i);
    if (k >= 0) return 4e9 - k;
    if (r.left) return -4e9 + r.x;
    const x = r.rankX ?? r.x;
    return r.alive ? x : -2e9 + x;
  };
  return G.runners.slice().sort((a, b) => key(b) - key(a));
}

function raceFinish(r) {
  if (!G.order.some((o) => o.s === r.i)) G.order.push({ s: r.i, t: G.levelTime });
  if (r.bot) { G.announce = `${r.name} escaped! Finish for 2nd`; return; }
  if (G.mode === 'bot') { G.screen = 'ending'; setTimeout(finishBotRace, 900); return; }
  onlineDone(r);
}

function finishBotRace() {
  G.screen = 'result';
  $('pauseBtn').classList.add('hidden');
  const [you, bot] = G.runners;
  const won = you.finished && G.order[0]?.s === 0;
  const tYou = G.order.find((o) => o.s === 0)?.t, tBot = G.order.find((o) => o.s === 1)?.t;
  const hits = Object.values(G.stats.hits).reduce((a, b) => a + b, 0);
  $('resultKicker').textContent = `Bot race, ${LEVELS[G.levelIdx].name}`;
  $('resultTitle').textContent = won ? `You beat the ${bot.name}!` : you.finished ? `${bot.name} got there first` : `Caught! The ${bot.name} wins`;
  const rows = [
    ['Your time', tYou != null ? `${tYou.toFixed(1)} s` : `caught at ${Math.round(you.x / 40)} m`],
    [bot.name, tBot != null ? `${tBot.toFixed(1)} s` : bot.alive ? `still running, ${Math.round(bot.x / 40)} m` : `caught at ${Math.round(bot.x / 40)} m`],
    ['Cash bags', `${you.loot} vs ${bot.loot}`],
    ['Hurdles you hit', `${hits}`],
    ['Lives left', `${Math.max(0, you.lives)}`],
  ];
  $('resultBody').innerHTML = `<dl class="tally">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  saveHistory(you.finished ? 'escaped' : 'caught');
  store.set('rg_cash', store.get('rg_cash', 0) + you.loot);
  Music.play('menu');
  if (!won) play('lose');
  const btns = [['Rematch', 'go', () => startLevel(G.levelIdx)]];
  if (won && G.levelIdx < LEVELS.length - 1) btns.push(['Next rooftop', '', () => startLevel(G.levelIdx + 1)]);
  btns.push(['Change bot', '', () => { toMenu(); openSheet('bot'); }], ['Main menu', '', toMenu]);
  setButtons(btns);
  show('result');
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
  if (G.mode === 'online') { if (!G.spectate && confirm('Leave this online race?')) toMenu(); return; }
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
  // three stars: escape, lose no lives on this stage, grab 60% of the cash on it
  const stars = escaped ? [true, r.lives >= (G.livesAtStart ?? 3), r.loot >= Math.ceil(courseLoot() * 0.6)] : [false, false, false];
  const got = stars.filter(Boolean).length, saved = store.get('rg_stars', {});
  if (got > (saved[G.levelIdx] || 0)) { saved[G.levelIdx] = got; store.set('rg_stars', saved); }
  store.set('rg_cash', store.get('rg_cash', 0) + r.loot);
  const doneNow = checkMissions(recordRun(r, escaped));
  $('resultKicker').textContent = `Stage ${G.levelIdx + 1} · ${lvl.name}`;
  $('resultTitle').textContent = escaped ? (last ? 'You got away!' : 'Escaped!') : 'Caught!';
  $('resultBody').innerHTML = `<div class="gm-bigstars">${['Escape', 'No lives lost', '60% cash'].map((l, k) => `<span class="gm-bigstar ${stars[k] ? 'on' : ''}" style="--d:${0.2 + k * 0.32}s"><i>★</i><small>${l}</small></span>`).join('')}</div>
    <div class="total" id="totalScore">0</div>
    ${isBest ? '<p class="newbest">New best!</p>' : `<p class="memory">Best ${Math.max(best, total)}</p>`}
    <div class="gm-rewards"><span class="gm-pill"><i class="coin">₹</i><b>+${r.loot}</b></span><span class="gm-pill">Style <b>${style}</b></span><span class="gm-pill">Time <b>${G.levelTime.toFixed(0)}s</b></span></div>
    ${missionStrip(doneNow)}`;
  countUp($('totalScore'), total);
  if (doneNow.length) setTimeout(() => play('perfect'), 1300);
  stars.forEach((on, k) => on && setTimeout(() => play('clean', 3 + k), 200 + k * 320));
  Music.play('menu');
  if (!escaped) play('lose');
  const retry = () => { G.score = G.levelStartScore; G.lives = startingLives(); startLevel(G.levelIdx); };
  const btns = [[ICON_HOME, 'gm-sq', toMenu, 'Home']];
  if (escaped) btns.push([ICON_RETRY, 'gm-sq', retry, 'Play this stage again']);
  if (escaped && !last) btns.push(['Next', 'go', () => startLevel(G.levelIdx + 1)]);
  if (!escaped) btns.push(['Try again', 'go', retry]);
  if (escaped && last) btns.push(['Play again', 'go', () => startGame('solo', 0)]);
  setButtons(btns);
  show('result');
}

// ---------------------------------------------------------------- missions
// Three personal missions at a time, set by the Hunter's AI (api/missions.js) from your weak spots.
// Every solo run is recorded in a small profile in this browser; missions are checked against it
// at the end of each run, and a new set is asked for once all three are done.
const MISSION_KEY = 'rg_missions';
let missionsLoading = false;

function recordRun(r, escaped) {
  const s = G.stats;
  const run = {
    stage: G.levelIdx + 1, escaped, time: Math.round(G.levelTime * 10) / 10, livesLost: Math.max(0, (G.livesAtStart ?? 3) - Math.max(0, r.lives)),
    falls: s.falls, hits: { ...s.hits }, clearedSlide: s.clearedSlide, clearedJump: s.clearedJump, loot: r.loot,
    perfects: s.perfects, tricks: s.tricks, comboBest: G.combo.best, smashes: s.smashes, bestStreak: s.bestStreak,
  };
  const p = store.get('rg_profile', { runs: 0, escapes: 0, loot: 0, lootMissed: 0, leadSum: 0, leadN: 0, recent: [] });
  p.runs++; if (escaped) p.escapes++;
  p.loot += r.loot; p.lootMissed += s.lootMissed; p.leadSum += s.leadSum; p.leadN += s.leadN;
  p.recent = [...p.recent, run].slice(-5);
  store.set('rg_profile', p);
  return run;
}

function checkMissions(run) {
  const M = store.get(MISSION_KEY, null);
  if (!M?.set?.length) return [];
  const done = [];
  for (const m of M.set) {
    if (m.done) continue;
    const got = missionProgress(m.id, m.n, m.stage, run);
    m.best = Math.max(m.best || 0, Math.min(got, m.n));
    if (got >= m.n) { m.done = true; done.push(m); store.set('rg_cash', store.get('rg_cash', 0) + (missionById(m.id)?.reward || 25)); }
  }
  store.set(MISSION_KEY, M);
  return done;
}

function missionStrip(done) {
  if (!done.length) return '';
  const all = store.get(MISSION_KEY, null)?.set?.every((m) => m.done);
  const cash = done.reduce((a, m) => a + (missionById(m.id)?.reward || 25), 0);
  // one line, so the buttons stay on screen on short phones
  const what = done.length === 1 ? missionText(done[0].id, done[0].n, done[0].stage) : `${done.length} missions complete`;
  return `<div class="gm-mdone"><div><span class="tick">✓</span><span class="t">${what}${all ? ' · all done, new missions on the home screen' : ''}</span><b>+${cash} ₹</b></div></div>`;
}

// Ask the AI for a new set when there is none, or when all three are done. A set the backup rules made
// while the AI was unreachable is swapped for an AI set later, as long as no progress was made on it.
async function loadMissions(force = false) {
  const M = store.get(MISSION_KEY, null);
  const byRules = M && M.source !== 'ai' && M.source !== 'claude';
  const untouched = M?.set?.every((m) => !m.done && !(m.best > 0));
  const retry = byRules && untouched && Date.now() - (M.at || 0) > 10 * 60 * 1000;
  if (missionsLoading || (!force && !retry && M?.set?.length && !M.set.every((m) => m.done))) return;
  missionsLoading = true;
  const unlocked = store.get('rg_unlocked', 0), profile = store.get('rg_profile', null);
  const recentMissions = store.get('rg_mission_log', []);
  let data = null;
  try {
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch('/api/missions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profile, unlocked, recentMissions }), signal: ctrl.signal });
    clearTimeout(tm);
    if (res.ok) data = await res.json();
  } catch { /* offline: the same rules run in the browser */ }
  if (!data?.missions?.length) data = { source: 'local', missions: ruleMissions(profile, { unlocked, exclude: recentMissions }), summary: '' };
  const set = data.missions.slice(0, 3).map((m) => ({ id: m.id, n: m.n, stage: m.stage || null, why: m.why, best: 0, done: false }));
  store.set(MISSION_KEY, { set, source: data.source, model: data.model || null, ai: data.ai || null, summary: data.summary || '', at: Date.now() });
  store.set('rg_mission_log', [...recentMissions, ...set.map((m) => m.id)].slice(-6));
  missionsLoading = false;
  renderMissionBadge();
  if (!$('missionsSheet').classList.contains('hidden')) renderMissions();
}

function renderMissionBadge() {
  const M = store.get(MISSION_KEY, null), b = $('missionBadge');
  if (!b) return;
  const n = M?.set?.filter((m) => m.done).length || 0;
  b.textContent = M?.set?.length ? `${n}/${M.set.length}` : '…';
  b.classList.toggle('new', !!M?.set?.length && n === 0 && !M.seen);
}

function renderMissions() {
  const M = store.get(MISSION_KEY, null);
  const list = $('missionList');
  if (!M?.set?.length) { list.innerHTML = '<p class="gm-hint">The Hunter is picking your missions…</p>'; loadMissions(); return; }
  M.seen = true; store.set(MISSION_KEY, M); renderMissionBadge();
  list.innerHTML = M.set.map((m) => {
    const t = missionById(m.id), binary = t?.binary, pct = binary ? (m.done ? 100 : 0) : Math.round(100 * Math.min(1, (m.best || 0) / m.n));
    return `<li class="${m.done ? 'done' : ''}">
      <span class="mi">${m.done ? '✓' : '🎯'}</span>
      <span class="mt"><b>${missionText(m.id, m.n, m.stage)}</b><small>${m.why || ''}</small>
        <span class="bar"><i style="width:${pct}%"></i></span><em>${m.done ? 'Done' : binary ? 'Not yet' : `Best ${m.best || 0} / ${m.n}`}</em></span>
      <span class="mr">+${t?.reward || 25} ₹</span></li>`;
  }).join('');
  const who = M.source === 'ai' || M.source === 'claude' ? `Set by ${M.ai || M.model || 'AI'} from your last runs` : 'Set by the game\u2019s rules (AI offline) from your last runs';
  $('missionFoot').textContent = `${who}${M.summary ? ` · ${M.summary.replace(/[.\s]+$/, '')}` : ''}. Solo stages only. New missions when all three are done.`;
}

function renderIntroMissions(stage) {
  const el = $('introMissions'); if (!el) return;
  const M = store.get(MISSION_KEY, null);
  const open = stage ? (M?.set || []).filter((m) => !m.done && (!m.stage || m.stage === stage)) : [];
  el.innerHTML = open.map((m) => `<li>🎯 ${missionText(m.id, m.n, m.stage)}</li>`).join('');
  el.hidden = !open.length;
}

function courseLoot() {
  let n = 0;
  for (const b of G.course.buildings) { n += b.items.filter((i) => i.type === 'loot').length; if (b.zip) n += b.zip.coins.length; }
  return Math.max(1, n);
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

// Back from a stage intro: solo goes back to the stage picker, races go back home.
function introBack() {
  const solo = G.mode === 'solo';
  toMenu();
  if (solo) show('stagesSheet');
}

function toMenu(keepRoom = false) {
  Heli.stop(0.4);
  if (!keepRoom) leaveRoom();
  G.spectate = false;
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
  const L = smashLook(G.levelIdx), cx = o.x + o.w / 2, cy = (o.y1 + o.y2) / 2;
  for (let i = 0; i < 16; i++) {
    if (G.fx.length > 300) G.fx.shift();
    G.fx.push({ x: cx + (Math.random() - 0.5) * o.w, y: cy + (Math.random() - 0.5) * (o.y2 - o.y1), vx: 120 + Math.random() * 380, vy: -160 - Math.random() * 320,
      life: 0.9 + Math.random() * 0.5, max: 1.4, color: L.cols[i % L.cols.length], size: L.size * (0.5 + Math.random() * 0.7), shard: true, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 18, floor: o.y2 });
  }
  if (L.mat === 'card') for (let i = 0; i < 8; i++) G.fx.push({ x: cx, y: cy, vx: (Math.random() - 0.2) * 220, vy: -60 - Math.random() * 120, life: 0.8 + Math.random() * 0.5, max: 1.3, color: '#e8dcc499', size: 8, puff: true }); // packing dust
  else burst(cx, cy, '#e0a866cc', 12, 260, 200, 2); // splinters
  shake(9); if (!G.quiet && G.mode !== 'online') G.hitstop = 0.06; play('smash', L.mat);
  if (G.demo) return;
  G.stats.cleanClears++; G.stats.smashes++; addStyle(r, 40, 'Smash');
  r.hunterDist = Math.min(HUNTER_MAX, r.hunterDist + 18);     // debris in his path
  radioLine('smash', 'hunter');
  if (!G.smashTold && !G.quiet) { G.smashTold = true; showToast('Smash! Hunter slowed', 1.4); }
  bumpStreak(r);
  if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(25);
}

function burst(x, y, color, n = 10, spread = 220, up = 160, size = 3) {
  if (G.fx.length > 260) G.fx.splice(0, n);
  for (let i = 0; i < n; i++) G.fx.push({ x, y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up, life: 0.5 + Math.random() * 0.4, max: 0.9, color, size });
}
function floatText(x, y, text, color = '#fff', big = false) {
  if (G.quiet || G.demo || !big) return;
  if (G.mode === 'duo') { G.floats.push({ x, y, text, color, big, life: 1.1 }); return; } // split screen keeps words by each runner
  G.callout = { text, color, t: 0 };
}
function shake(a) { if (!G.quiet) G.shake = Math.max(G.shake, a); }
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
  for (const k of ['cashPop', 'comboPop', 'dashPop']) if (G[k] > 0) G[k] = Math.max(0, G[k] - dt * 1.6);
  if (G.callout) { G.callout.t += dt; if (G.callout.t > 1.05) G.callout = null; }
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
  if (C.mult > before) { G.comboPop = 0.5; play('comboUp', C.mult); }
}
function breakCombo(r) {
  if (G.quiet) return;
  const C = G.combo;
  C.n = 0; C.mult = 1; C.t = 0;
}
function bulletTime(sec, slow) {
  if (G.demo || G.quiet || G.mode === 'online') return; // online clocks must stay in step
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
    if (r.charges < r.maxCharges) { r.charges++; G.dashPop = 0.6; play('charge'); radioLine('charge', 'driver'); }
    else play('clean', r.streak);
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
  jump:  { need: 'jump',  swipe: 'Swipe up to jump', touch: 'Tap right to jump', keys: 'to jump', key: '↑', alt: 'Space' },
  slide: { need: 'slide', swipe: 'Swipe down to slide', touch: 'Tap left to slide', keys: 'to slide', key: '↓', alt: 'S' },
  flip:  { need: 'jump',  swipe: 'Tap in the air to flip', touch: 'Tap in the air to flip', keys: 'in the air to flip', key: '↑', alt: 'Space' },
  dash:  { need: 'dash',  swipe: 'Swipe right to dash', touch: 'Swipe right to dash', keys: 'to dash', key: '→', alt: 'D' },
};
const TUT_ORDER = ['jump', 'slide', 'flip', 'dash'];
G.inputMode = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
G.ctrl = localStorage.getItem('rg_controls') === 'zones' ? 'zones' : 'swipe'; // swipe like a mobile runner, or the old tap-left/tap-right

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
  if (r && !skipped) { floatText(r.x + 60, r.y - 150, 'Go!', COLORS.sodium, true); play('perfect'); }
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
  const r = G.runners[0]; floatText(r.x + 40, r.y - 120, 'Got it!', COLORS.cash, true); play('select');
  if (TUT_ORDER.every((k) => T.done.has(k))) setTimeout(() => G.tut && tutFinish(false), 600);
  return false;
}

function drawTutorial() {
  const T = G.tut; if (!T?.active) return;
  const a = T.active, st = TUT_STEPS[a.step], touch = G.inputMode === 'touch';
  const r = G.runners[0], camX = r.x - G.camRX, t = G.time;
  ctx.save();
  ctx.fillStyle = 'rgba(8,7,10,0.5)'; ctx.fillRect(0, 0, W, H);
  // ring around what you are reacting to
  const [tx, ty] = use3d() ? view3d.toScreen(a.x, a.y) : [a.x - camX, a.y - (r.camY || 0)], pr = 26 + 5 * Math.sin(t * 6);
  ctx.strokeStyle = COLORS.sodium; ctx.lineWidth = 3; ctx.setLineDash([7, 6]); ctx.lineDashOffset = -t * 30;
  ctx.beginPath(); ctx.arc(tx, ty, pr, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  const shakeX = a.wrong > 0 ? Math.sin(a.wrong * 60) * 8 : 0;
  ctx.translate(shakeX, 0);
  // step counter and skip
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 15px ${FONT}`;
  edgeText(`Tutorial ${T.n + 1} of ${TUT_ORDER.length}   ·   ${touch ? 'Skip ✕' : 'Esc to skip'}`, W / 2, 71, '#f6eedf');
  if (touch && G.ctrl === 'swipe') {
    // a finger sliding the way to swipe, with a fading trail; the flip step is a tap
    const dir = st.need === 'slide' ? [0, 1] : st.need === 'dash' ? [1, 0] : [0, -1], tap = a.step === 'flip';
    const cx = W / 2, cy = H * 0.52, ph = (t * 1.15) % 1, len = 120;
    const sx = cx - dir[0] * len / 2, sy = cy - dir[1] * len / 2;
    const fx = tap ? cx : sx + dir[0] * len * ph, fy = tap ? cy : sy + dir[1] * len * ph;
    if (!tap) {
      const g = ctx.createLinearGradient(sx, sy, fx, fy);
      g.addColorStop(0, 'rgba(255,181,71,0)'); g.addColorStop(1, 'rgba(255,181,71,0.9)');
      ctx.strokeStyle = g; ctx.lineWidth = 16; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(fx, fy); ctx.stroke(); ctx.lineCap = 'butt';
    } else { const p2 = (t * 1.6) % 1; ctx.strokeStyle = `rgba(255,255,255,${1 - p2})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(fx, fy, 16 + p2 * 34, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(fx, fy, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f0c9a8'; ctx.beginPath(); ctx.ellipse(fx + 5, fy + 26, 10, 18, -0.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.font = `30px ${GAMEFONT}`; ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = COLORS.ink; ctx.fillStyle = '#fff';
    const label = st.swipe.toUpperCase();
    ctx.strokeText(label, W / 2, H - 62); ctx.fillText(label, W / 2, H - 62);
  } else if (touch) {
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
    ctx.font = `28px ${GAMEFONT}`; ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = COLORS.ink; ctx.fillStyle = '#fff';
    ctx.strokeText(st.touch.toUpperCase(), W / 2, H - 70); ctx.fillText(st.touch.toUpperCase(), W / 2, H - 70);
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
    ctx.fillStyle = '#f6eedf'; ctx.font = `700 18px ${FONT}`; ctx.fillText('or', kx + 4, ky - 6);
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
    if (r.charges <= 0 || r.dashT > 0) { if (r.charges <= 0) floatText(r.x, r.y - 80, `Dash in ${Math.ceil(r.refillT - r.refill)}s`, '#ffffffaa'); return; }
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
  if (reason === 'fell') G.stats.falls++;
  if (reason === 'fell' && worldOf(G.levelIdx) === 'harbour') { burst(r.x, H - 10, '#9fd3ffee', 26, 260, 420, 3); burst(r.x, H - 10, '#ffffffcc', 12, 140, 300, 2); play('splash'); }
  const saved = !G.tut && !G.demo && r.shield > 0 && G.mode === 'solo'; // Second chance (shop): first slip is free
  if (saved) { r.shield--; G.stats.shieldSaves = (G.stats.shieldSaves || 0) + 1; }
  if (!G.tut && !saved) r.lives--;   // mistakes during the tutorial are free
  if (G.demo) { // home-screen chase: never ends, just put the runner back on a roof ahead
    r.lives = 99; r.hunterDist = 110; r.streak = 0;
    if (reason === 'fell') {
      const b = G.course.buildings.find((x) => x.x > r.x - 20) || G.course.buildings[G.course.buildings.length - 1];
      r.x = b.x + 40; r.y = b.top; r.vy = 0; r.onGround = true; r.path = []; r.climb = null; r.flipT = -1; r.flips = 0; r.zip = null;
    }
    return;
  }
  if (!G.quiet) { G.flash = 0.5; shake(14); play(reason === 'fell' ? 'fall' : 'caught'); radioLine(reason === 'fell' ? 'fall' : 'close', 'hunter'); if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(reason === 'fell' ? [60, 40, 60] : 120); }
  r.streak = 0; r.dashT = 0; r.brakeT = 0; r.zip = null; r.hero = false; r.heroArm = false;
  if (!G.quiet) { G.bullet = 0; G.counter = null; }
  breakCombo(r);
  const who = G.mode === 'duo' ? `P${r.i + 1}: ` : '';
  showToast(saved ? '🛡 Second chance! No life lost' : `${who}${reason === 'fell' ? 'Fell!' : 'Caught!'}`, 1.5, !saved);
  if (r.lives <= 0) {
    r.alive = false;
    if (G.mode === 'solo') { G.lives = 0; setTimeout(() => finishSolo(false), 700); G.screen = 'ending'; }
    else if (r.bot) G.announce = `${r.name} caught! Finish to win`;
    else if (G.mode === 'bot') { G.screen = 'ending'; setTimeout(finishBotRace, 700); }
    else if (G.mode === 'online') onlineDone(r);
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
  if (r.charges < r.maxCharges) { // dash refills over time
    r.refill += dt;
    if (r.refill >= r.refillT) { r.refill = 0; r.charges++; if (!G.demo) { G.dashPop = 0.6; play('charge'); } }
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
    if (r.jumpKind === 'long' && !G.demo && !G.quiet && G.mode !== 'online' && G.levelTime - G.lastHero > 5) {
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
      G.cashPop = 0.35; play('coin'); addStyle(r, 0, 'Cash');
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
        if (r.wallT <= 0) { G.stats.hits.gap++; G.stats.recent.gap++; r.wallT = 0.6; r.streak = 0; breakCombo(r); if (!G.demo && !HINTS.wall) { HINTS.wall = true; floatText(r.x, r.y - 112, 'Jump earlier', '#ff8fa3', true); } }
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
      r.zip = za; za.used = !G.demo; r.vy = 0; r.flipT = -1; r.flips = 0; r.hero = false; r.heroArm = false; if (!G.quiet) G.bullet = 0;
      G.stats.zips++; play('zip'); addStyle(r, 40, 'Zipline');
    }
  }
  if (r.heroArm && !r.onGround && r.vy > -420) {
    r.heroArm = false; r.hero = true; G.stats.heroLeaps++;
    bulletTime(0.8, 0.28);
    if ((HINTS.heroFlip = (HINTS.heroFlip || 0) + 1) <= 2) floatText(r.x + 40, r.y - 120, 'Tap to flip!', COLORS.p1, true);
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
    if (G.quiet) { /* hints are for people */ }
    else if (ahead && wld === 'glass' && ahead.type === 'sign' && !HINTS.cradle) { HINTS.cradle = true; showToast('Cradle: slide under, or run when it lifts', 2.4); }
    else if (ahead && ahead.type === 'crate' && r.charges > 0 && !HINTS.smash && G.levelTime > 6) {
      HINTS.smash = true; showToast(G.inputMode === 'touch' ? 'Boxes break! Swipe → or tap ⚡' : 'Boxes break! Dash → through them', 2.4);
    }
  }
  if (!G.demo && !G.quiet && !G.zipHinted && r.lastRoof?.zip && r.lastRoof.zip.x0 - r.x < 420 && r.lastRoof.zip.x0 > r.x) {
    G.zipHinted = true; showToast('Zipline! Jump at the edge', 2.2);
  }

  // obstacles
  const h = r.slideT > 0 && r.onGround ? PHYS.SLIDE_H : PHYS.RUN_H;
  if (roof) {
    for (const o of roof.obs) {
      if (r.hit.has(o.id)) continue;
      const inX = r.x + 11 > o.x && r.x - 11 < o.x + o.w, inY = r.y > o.y1 + 2 && r.y - h < o.y2 - 2;
      const solid = obstacleActive(o, G.levelIdx, G.time);
      // glass towers: running upright under the cleaning cradle while it is winched up is a timing trick
      if (inX && inY && !solid && !o.broken && o.type === 'sign') o.timedBy = r.i;
      if (inX && inY && solid) {
        // dashing straight into a crate or barrier smashes it instead of tripping you
        if (r.dashT > 0 && o.type === 'crate') { smash(r, o); continue; } // boxes and crates break; tanks and machines do not
        r.hit.add(o.id);
        if (r.invulnT <= 0) {
          r.stumbleT = 0.45; r.invulnT = 0.8; r.dashT = 0;
          G.stats.hits[o.type]++; G.stats.recent[o.type]++;
          
          r.streak = 0; r.perfectId = null; shake(7); play('hit'); radioLine('hit', 'hunter'); breakCombo(r);
          burst(o.x, r.y - 30, o.type === 'sign' ? '#ff4fd8' : '#ffb547', 14, 260, 200, 3);
          r.hunterDist -= 10 + 25 * ag;
          if (navigator.vibrate && !G.demo) navigator.vibrate(40);
        }
      }
      // cleared cleanly: build a streak; every 3 in a row earns a dash charge
      if (!r.hit.has(o.id) && !r.passed.has(o.id) && o.x + o.w < r.x - 12) {
        r.passed.add(o.id); G.stats.cleanClears++;
        if (OBSTACLE_TYPES[o.type].kind === 'slide') G.stats.clearedSlide++; else G.stats.clearedJump++;
        if (o.timedBy === r.i && !G.demo) { addStyle(r, 25, 'Cradle timed'); play('perfect'); bumpStreak(r); continue; }
        addStyle(r, 5, OBSTACLE_TYPES[o.type].kind === 'slide' ? 'Slide' : r.jumpKind === 'vault' ? 'Vault' : r.jumpKind === 'kong' ? 'Dive vault' : 'Clean');
        if (!bumpStreak(r)) play('clean', r.streak);
        if (r.perfectId === o.id) { r.perfectId = null; G.stats.perfects++; addStyle(r, 30, 'Perfect'); floatText(o.x + o.w / 2, o.y1 - 40, 'Perfect!', COLORS.ice, true); play('perfect'); radioLine('perfect', 'driver'); }
        if (r.streak === 6 || r.streak === 12) radioLine('streak', 'driver');
      }
    }
    for (const it of roof.items) {
      if (r.taken.has(it.id)) continue;
      if (it.x < r.x - 40) { if (it.type === 'loot' && !it.missed) { it.missed = true; G.stats.lootMissed++; } continue; }
      const reach = it.type === 'loot' ? r.magnet : 0, up = it.type === 'loot' ? r.magnetUp : 0; // Cash magnet (shop)
      if (Math.abs(it.x - r.x) < 28 + reach && it.y > r.y - h - 24 - up && it.y < r.y + 12) {
        if (reach && Math.abs(it.x - r.x) >= 28) burst(it.x, it.y, '#7ff0b5', 5, 120, 60, 2); // pulled in
        r.taken.add(it.id);
        if (it.type === 'loot') { r.loot++; G.stats.loot++; if (G.mode === 'solo' && !G.demo) G.score += 50; G.cashPop = 0.35; burst(it.x, it.y, '#f5c542', 8, 160, 120, 2.5); play('coin'); addStyle(r, 0, 'Cash'); }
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
      play('closeCall'); radioLine('close', 'hunter');
    }
    const danger = 1 - clamp(r.hunterDist / HUNTER_MAX, 0, 1);
    if (!G.quiet) Music.setIntensity((danger - 0.3) / 0.6);
    if (danger > 0.72 && G.time - (G.lastBeat || 0) > 0.75) { G.lastBeat = G.time; play('heartbeat'); }
  }
  r.path.push([r.x, r.y, r.onGround ? 0 : 1, r.slideT > 0 && r.onGround ? 1 : 0, r.zip ? 1 : 0]);
  if (r.path.length > 700) r.path.splice(0, 100);
  if (C.escapeX != null && r.x >= C.escapeX) {
    r.finished = true;
    if (G.mode === 'solo' && !G.demo) startFinale(r);
    else if (G.mode === 'solo') { G.screen = 'ending'; setTimeout(() => finishSolo(true), 900); }
    else if (G.mode === 'duo') { G.screen = 'ending'; setTimeout(() => finishDuo(r), 900); }
    else raceFinish(r);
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
    play('sloppy'); shake(5);
    return;
  }
  if (r.flips > 0) {
    const n = Math.min(r.flips, 2), pts = TRICK_POINTS[n] * (r.hero ? 2 : 1);
    G.stats.tricks += n;
    addStyle(r, pts, n === 2 ? 'Double flip' : 'Flip');
    if (n === 2 || r.hero) floatText(r.x, r.y - 100, n === 2 ? 'Double flip!' : 'Flip!', COLORS.sodium, true);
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
  if (G.screen === 'play' && r === me() && !G.quiet) {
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
  const C = G.course, r = me();
  if (!C || !r || G.demo || G.fin) return;
  // Grows with distance AND with time, so it keeps climbing even if you fall and restart a section,
  // and never drops back within a level. Online it follows the race clock alone, the same on every phone.
  const k = G.mode === 'online' ? Math.min(1, G.levelTime / RAMP_SECONDS * 1.2) : Math.max(progressOf(r), Math.min(1, G.levelTime / RAMP_SECONDS));
  const target = C.baseSpeed * (1 + SPEED_RAMP * k);
  if (target > C.speed) C.speed += (target - C.speed) * Math.min(1, dt * 1.5);
  const m = C.speed / C.baseSpeed;
  Music.setSpeed(m);
  Ambience.setRush((m - 1) / SPEED_RAMP);
  const step = Math.floor((m - 1) / 0.1 + 0.02); // 1 = +10%, 2 = +20%, 3 = +30%
  if (step > (G.speedStep || 0)) {
    G.speedStep = step;
    if (G.screen === 'play' && !G.spectate) { floatText(r.x + 40, r.y - 95, 'Faster!', COLORS.sodium, true); play('speedUp'); }
  }
}

function update(dt) {
  G.levelTime += dt;
  const Cb = G.combo;
  if (Cb.t > 0) { Cb.t -= dt; if (Cb.t <= 0) { Cb.n = 0; Cb.mult = 1; } }
  if (Cb.labelT > 0) Cb.labelT -= dt;
  if (me()) updateBirds(me(), dt);
  for (const r of G.runners) { for (const t of r.trail) t.life -= dt; r.trail = r.trail.filter((t) => t.life > 0); }
  ensureCourse();
  rampSpeed(dt);
  for (const r of G.runners) {
    if (r.remote) { updateRemote(r, dt); animate(r, dt); continue; }
    if (r.bot) { simAs(r, () => { autopilot(r); updateRunner(r, dt); animate(r, dt); }); continue; }
    updateRunner(r, dt); animate(r, dt);
  }
  if (G.announce) { showToast(G.announce, 2.6); play('alert'); G.announce = null; }
  if (G.mode === 'online') { G.netT = (G.netT || 0) + dt; if (G.netT > 1 / 15) { G.netT = 0; sendState(); } }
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
  return { p: G.me || 0, action: x < 0.33 ? 'slide' : 'jump' };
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
  if (G.screen === 'play' && G.mode !== 'duo') { // the dash button
    const rect = canvas.getBoundingClientRect(), b = dashBtn();
    const x = (e.clientX - rect.left) / rect.width * W, y = (e.clientY - rect.top) / rect.height * H;
    if (Math.hypot(x - b.x, y - b.y) < b.r + 14) { act(G.me || 0, 'dash'); return; }
  }
  const z = zoneAction(e.clientX, e.clientY);
  if (G.screen === 'play') { const rect = canvas.getBoundingClientRect(); G.ripples = (G.ripples || []).slice(-5); G.ripples.push({ x: (e.clientX - rect.left) / rect.width * W, y: (e.clientY - rect.top) / rect.height * H, t: 0, c: z.action === 'jump' ? '139,233,255' : z.action === 'slide' ? '255,181,71' : '255,255,255' }); }
  const tc = { x: e.clientX, y: e.clientY, t: performance.now(), z, done: false, timer: 0 };
  touches.set(e.pointerId, tc);
  if (ctrlMode() === 'zones') { act(z.p, z.action); return; }
  // swipe controls: a swipe acts as soon as it is clear; a tap jumps when the finger lifts (or after a short hold)
  tc.timer = setTimeout(() => { if (!tc.done) { tc.done = true; act(z.p, 'jump'); } }, 190);
}, { passive: false });
const ctrlMode = () => (G.mode === 'duo' ? 'zones' : G.ctrl);
// Swipes add to the tap: swipe right = dash, swipe left = brake, swipe down = slide, swipe up = jump.
canvas.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId);
  if (!t || t.done || performance.now() - t.t > 400) return;
  const k = ctrlMode() === 'swipe' ? 18 : 30 / Math.max(cssScale, 0.5);
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  if (Math.abs(dx) > k && Math.abs(dx) > Math.abs(dy)) { clearTimeout(t.timer); act(t.z.p, dx > 0 ? 'dash' : 'brake'); t.done = true; }
  else if (Math.abs(dy) > k) { clearTimeout(t.timer); act(t.z.p, dy > 0 ? 'slide' : 'jump'); t.done = true; }
});
const endTouch = (e) => { const t = touches.get(e.pointerId); if (t) clearTimeout(t.timer); touches.delete(e.pointerId); };
canvas.addEventListener('pointerup', (e) => {
  const t = touches.get(e.pointerId);
  if (t && !t.done && ctrlMode() === 'swipe') { t.done = true; act(t.z.p, 'jump'); } // a tap
  endTouch(e);
});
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
  if (k === 'Escape' && openSheets().length) { hide(openSheets().pop()); return; }
  if (k === 'Escape' || k === 'p' || k === 'P') { G.screen === 'play' ? pause() : G.screen === 'paused' && resume(); return; }
  if (G.counter && G.screen === 'play' && G.runners[0]) { resolveCounter(G.runners[0]); return; }
  if (k === 'm' || k === 'M') { toggleSetting('music'); return; }
  if (k === 'v' || k === 'V') { toggleSetting('voice'); return; }
  if (G.screen === 'intro' && (k === 'Enter' || k === ' ') && !$('startBtn').disabled) { beginPlay(); return; }
  if (G.screen === 'intro' && k === 'Escape') { introBack(); return; }
  if (G.screen === 'menu' && k === 'Enter' && !openSheets().length) { show('stagesSheet'); return; }
  if (G.screen === 'menu' && k === 'Enter' && openSheets().join() === 'stagesSheet') { hide('stagesSheet'); startGame('solo', chosenLevel); return; }
  if (G.mode === 'duo') {
    if (k === 'w' || k === 'W') act(0, 'jump');
    if (k === 's' || k === 'S') act(0, 'slide');
    if (k === 'ArrowUp') act(1, 'jump');
    if (k === 'ArrowDown') act(1, 'slide');
    return;
  }
  const p = G.me || 0;
  if (k === ' ' || k === 'ArrowUp' || k === 'w' || k === 'W') act(p, 'jump');
  if (k === 'ArrowDown' || k === 's' || k === 'S') act(p, 'slide');
  if (k === 'ArrowRight' || k === 'd' || k === 'D') act(p, 'dash');
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') { act(p, 'brake'); if (me() && G.screen === 'play') me().brakeHeld = true; }
});
addEventListener('keyup', (e) => {
  if (['ArrowLeft', 'a', 'A'].includes(e.key) && me()) me().brakeHeld = false;
});
document.addEventListener('visibilitychange', () => { if (document.hidden && G.mode !== 'online') pause(); });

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
  // the other racers: a faint ghost in split screen, a full rival with a name tag when racing a bot or friends
  for (const o of G.runners) {
    if (o === r || !o.alive) continue;
    const ox = o.x - camX;
    if (ox < -60 || ox > viewW + 60) continue;
    if (G.mode === 'duo') { ctx.globalAlpha = 0.35; drawRig(ctx, o.rig, camX, { color: o.color, bag: true }); ctx.globalAlpha = 1; continue; }
    shadow(ox, o.y);
    drawRig(ctx, o.rig, camX, { outfit: o.outfit, color: o.color, bag: true, scarf: o.color, time: G.time });
    ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'center';
    const tw = ctx.measureText(o.name).width + 14, ty = o.y - (o.slideT > 0 ? 54 : 86);
    edgeText(o.name, ox, ty, o.color);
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
      outfit: G.mode === 'duo' && r.i === 1 ? null : r.outfit, color: r.color, bag: true, scarf: COLORS.sodium, time: G.time, glow: 'rgba(139,233,255,0.4)',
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
  for (const f of G.floats) drawCallout(f, f.x - camX, f.y);
  ctx.globalAlpha = 1;
  ctx.restore();

  drawWeather(ctx, camX, viewW, li, G.time, atm);
  drawForeground(ctx, camX, viewW, G.time, li);
  ctx.restore();
}

// ---------------------------------------------------------------- 3D view
// Same game, same rules: only the picture changes. view3d draws the city and the characters; this
// draws what stays 2D on top of it (name tags, sparks, floating text, the Counter prompt, finale shot).
function use3d() { return !!view3d && settings.view3d !== false && !view3dFailed; }
function load3d() {
  if (view3dFailed || settings.view3d === false) return;
  if (view3d) { document.body.classList.add('three'); return; }
  import('./three/view3d.js').then((m) => {
    try {
      view3d = new m.View3D(canvas3d);
      resize();
      document.body.classList.add('three');
    } catch (e) { console.warn('3D view unavailable, staying 2D', e); view3dFailed = true; }
  }).catch((e) => { console.warn('3D view failed to load, staying 2D', e); view3dFailed = true; });
}

function drawLane3D(r, top, height, cropTop = 0) {
  const V = view3d, F = G.fin, li = G.levelIdx, TAU = Math.PI * 2;
  const atm = G.atm = atmosphere(timeOfDay(li, G.demo ? 0.3 : progressOf(r)));
  V.renderLane(G, r, { top, height, cropTop, W, H, camRX: G.camRX ?? RX, atm });
  ctx.save();
  ctx.beginPath(); ctx.rect(0, top, W, height); ctx.clip();
  const at = (x, y) => { const m = V.affineAt(x, y); ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0); ctx.transform(...m); };
  const reset = () => ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  const k = V.affineAt(r.x, r.y)[0]; // screen units per world unit near the runner
  // zip-line grips and birds, laid into the scene
  for (const b of G.course.buildings) {
    if (b.x + b.w < r.x - 600 || b.x > r.x + 1600) continue;
    const z = b.zip;
    if (z && !z.used && r.zip !== z) {
      at(z.x0, z.y0); const p = 0.5 + 0.5 * Math.sin(G.time * 6), x0 = z.x0;
      ctx.fillStyle = `rgba(139,233,255,${0.25 + 0.35 * p})`; ctx.beginPath(); ctx.arc(x0 + 10, z.y0 + 8, 9 + p * 4, 0, TAU); ctx.fill();
      ctx.strokeStyle = COLORS.p1; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x0 + 6, z.y0 + 1); ctx.lineTo(x0 + 10, z.y0 + 14); ctx.lineTo(x0 + 14, z.y0 + 1); ctx.stroke();
    }
    if (b.birds) for (const bd of b.birds) { at(bd.x, bd.y); drawBird(bd, 0); }
  }
  reset();
  // rivals' name tags
  if (G.mode !== 'duo') for (const o of G.runners) {
    if (o === r || !o.alive) continue;
    const [sx, sy, sz] = V.toScreen(o.x, o.y - (o.slideT > 0 ? 54 : 86));
    if (sz > 1 || sx < -60 || sx > W + 60) continue;
    ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'center';
    const tw = ctx.measureText(o.name).width + 14;
    edgeText(o.name, sx, sy, o.color);
  }
  // dash afterimages
  for (const t of r.trail) { ctx.globalAlpha = t.life * 1.2; at(t.x, t.y); drawJoints(ctx, t.L, t.x, t.y, 1, { color: '#8be9ff' }); }
  ctx.globalAlpha = 1; reset();
  if (F) { at(F.bullet ? F.bullet.x : F.mx || r.x, F.my || r.y - 40); drawFinaleFx(F, 0); reset(); }
  if (G.counter && r.alive) { const h = r.hspot || hunterSpot(r); const [sx, sy] = V.toScreen(h.x, h.y - 42); drawCounterPrompt(sx, sy); }
  // sparks and floating text, each placed where it is in the scene
  for (const p of G.fx) {
    const [sx, sy, sz] = V.toScreen(p.x, p.y); if (sz > 1) continue;
    const sz2 = p.size * k;
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.color;
    if (p.shard) { ctx.save(); ctx.translate(sx, sy); ctx.rotate(p.rot); ctx.beginPath(); ctx.moveTo(-sz2 / 2, -sz2 / 3); ctx.lineTo(sz2 / 2, -sz2 / 2); ctx.lineTo(sz2 / 3, sz2 / 2); ctx.closePath(); ctx.fill(); ctx.restore(); }
    else if (p.puff) { ctx.globalAlpha *= 0.55; ctx.beginPath(); ctx.arc(sx, sy, sz2, 0, TAU); ctx.fill(); }
    else ctx.fillRect(sx - sz2 / 2, sy - sz2 / 2, sz2, sz2);
  }
  ctx.globalAlpha = 1; ctx.textAlign = 'center';
  for (const f of G.demo ? [] : G.floats) {   // the home-screen chase stays wordless
    const [sx, sy, sz] = V.toScreen(f.x, f.y); if (sz > 1) continue;
    drawCallout(f, sx, sy);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// Callouts ("PERFECT", "+50", "DOUBLE FLIP"): pop in a little too big, settle, float up and fade.
function drawCallout(f, sx, sy) {
  const age = 1.1 - f.life;
  const pop = age < 0.1 ? 0.55 + age / 0.1 * 0.65 : age < 0.2 ? 1.2 - (age - 0.1) / 0.1 * 0.2 : 1;
  ctx.save();
  ctx.translate(sx, sy); ctx.scale(pop, pop);
  ctx.globalAlpha = clamp(f.life * 2.4, 0, 1);
  const text = f.text.toUpperCase();
  ctx.font = f.big ? `27px ${GAMEFONT}` : `18px ${GAMEFONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = f.big ? 8 : 6; ctx.strokeStyle = '#140f22'; ctx.strokeText(text, 0, 0);
  ctx.fillStyle = f.color; ctx.fillText(text, 0, 0);
  if (f.big) { ctx.globalAlpha *= 0.35; ctx.fillStyle = '#fff'; ctx.save(); ctx.beginPath(); ctx.rect(-400, -30, 800, 26); ctx.clip(); ctx.fillText(text, 0, 0); ctx.restore(); }
  ctx.restore();
}

// The one callout on screen: just under the progress bar, pops in, holds, and fades.
function drawCalloutFixed() {
  const c = G.callout;
  if (!c || G.toast?.alert) return;
  const t = c.t, pop = t < 0.09 ? 0.4 + t / 0.09 * 0.8 : t < 0.18 ? 1.2 - (t - 0.09) / 0.09 * 0.2 : 1;
  ctx.save();
  ctx.translate(W / 2, H * 0.31 - Math.max(0, t - 0.7) * 30); ctx.scale(pop, pop); ctx.rotate(-0.03);
  ctx.globalAlpha = clamp((1.05 - t) * 4, 0, 1);
  ctx.font = `40px ${GAMEFONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const text = c.text.toUpperCase();
  ctx.lineWidth = 10; ctx.strokeStyle = '#140f22'; ctx.strokeText(text, 0, 0);
  ctx.fillStyle = c.color; ctx.fillText(text, 0, 0);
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
  play('brake');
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
    if (k > 1.15) { F.phase = 'run'; F.facing = 1; F.gunOut = false; F.spin = 0; Voice.say('Get in! Go, go, go!', 'driver'); Heli.start(); } // the chopper is heard only for the getaway itself
  } else if (F.phase === 'run') {
    rs = { mode: 'run' };
    r.x += 280 * dt; r.phase += (280 * dt) / 30;
    if (r.x >= G.course.escapeX + 78) { F.phase = 'climb'; F.climbT = T; play('climb'); Heli.lift(); }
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
  Heli.stop(2);
  Music.duck(false);
  finishSolo(true);
}

// Text with a dark edge, readable over the scene without a box behind it.
function edgeText(text, x, y, fill, maxW, width = 4) {
  ctx.lineJoin = 'round'; ctx.lineWidth = width; ctx.strokeStyle = '#140f22';
  if (maxW) { ctx.strokeText(text, x, y, maxW); ctx.fillStyle = fill; ctx.fillText(text, x, y, maxW); }
  else { ctx.strokeText(text, x, y); ctx.fillStyle = fill; ctx.fillText(text, x, y); }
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
  ctx.fillStyle = '#ffffff26'; roundRect(x, y, w, 6, 3); ctx.fill();
  ctx.fillStyle = danger > 0.7 ? COLORS.hunter : danger > 0.45 ? '#ff8a3d' : '#e4d9c6';
  roundRect(x, y, Math.max(6, w * danger), 6, 3); ctx.fill();
  ctx.font = `13px ${GAMEFONT}`; ctx.textAlign = 'left';
  ctx.fillStyle = danger > 0.7 ? COLORS.hunter : '#e4d9c6';
  ctx.fillText(danger > 0.7 ? 'DANGER!' : 'HUNTER', x + w + 8, y + 7);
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
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 1;
  const HUD_R = hudRight();
  const lvl = LEVELS[G.levelIdx];
  ctx.textBaseline = 'alphabetic';
  if (G.mode !== 'duo') {
    const r = me();
    for (let i = 0; i < Math.max(3, G.livesAtStart || 3, r.lives); i++) drawHeart(26 + i * 24, 16, i < r.lives);
    drawHunterMeter(16, 40, r, 104);
    if (G.mode !== 'solo') drawRaceHUD(r, HUD_R);
    else {
    // score + cash (right, clear of the pause button)
    ctx.textAlign = 'right'; ctx.font = `34px ${GAMEFONT}`; ctx.fillStyle = '#fff';
    ctx.fillText(Math.floor(G.score).toString(), W - HUD_R, 40);
    const cp = 1 + (G.cashPop || 0) * 0.9;
    ctx.save(); ctx.translate(W - HUD_R, 60); ctx.scale(cp, cp);
    ctx.font = `17px ${GAMEFONT}`; ctx.fillStyle = COLORS.cash; ctx.fillText(`₹ ${r.loot}`, 0, 0); ctx.restore();
    }
    const Cb = G.combo;
    if (Cb.n > 0 && Cb.mult >= 2) {   // only once a real combo is going
      const cx = W - HUD_R, cy = 96;
      const zp = 1 + (G.comboPop || 0) * 0.8;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(zp, zp);
      ctx.font = `32px ${GAMEFONT}`; ctx.fillStyle = Cb.mult >= 3 ? COLORS.sodium : '#fff';
      ctx.fillText(`×${Cb.mult}`, 0, 0); ctx.restore();
      ctx.fillStyle = '#100e14aa'; roundRect(cx - 120, cy + 8, 120, 5, 2.5); ctx.fill();
      ctx.fillStyle = Cb.mult >= 3 ? COLORS.sodium : COLORS.p1; roundRect(cx - 120, cy + 8, Math.max(5, 120 * Cb.t / COMBO_T), 5, 2.5); ctx.fill();
    }
    drawProgress(W / 2 - 120, 20, 240, progressOf(r), r.color);
    for (const o of G.runners) { // rivals as dots on the same bar
      if (o === r || o.left) continue;
      ctx.globalAlpha = o.alive ? 1 : 0.4;
      ctx.fillStyle = o.color; ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(W / 2 - 120 + 240 * progressOf(o), 24, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    drawDashButton(r);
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
  // AI status chip (bottom left): who is steering the Hunter, and how hard
  ctx.font = `12px ${GAMEFONT}`; ctx.textAlign = 'left';
  const txt = `${aiLive() ? G.aiSource.toUpperCase() : 'OFFLINE AI'} · HUNTER LV ${G.strategy.hunterSpeed}`;
  ctx.fillStyle = aiLive() ? COLORS.p1 : COLORS.sodium;
  ctx.beginPath(); ctx.arc(24, H - 23, 4.5, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.strokeStyle = '#140f22'; ctx.stroke(); ctx.fill();
  edgeText(txt, 34, H - 19, '#f6eedf');
  // control hints for the first seconds (phones; keyboards learn from the tutorial)
  if (G.levelTime < 6 && G.mode !== 'duo' && !G.tut && G.inputMode === 'touch' && G.ctrl === 'swipe') {
    ctx.globalAlpha = clamp(6 - G.levelTime, 0, 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const chips = [['↑', 'JUMP'], ['↓', 'SLIDE'], ['→', 'DASH']], cw = 96;
    chips.forEach(([g, l], k) => {
      const x = W / 2 + (k - 1) * (cw + 10);
      ctx.font = `22px ${GAMEFONT}`; edgeText(g, x - 26, H - 74, COLORS.sodium);
      ctx.font = `17px ${GAMEFONT}`; edgeText(l, x + 10, H - 74, '#fff');
    });
    ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;
  }
  if (G.levelTime < 6 && G.mode !== 'duo' && !G.tut && G.inputMode === 'touch' && G.ctrl === 'zones') {
    ctx.globalAlpha = 0.8 * clamp(6 - G.levelTime, 0, 1);
    ctx.fillStyle = '#ffffff30'; ctx.fillRect(W * 0.33, 96, 2, H - 160);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `700 17px ${FONT}`;
    ctx.fillText('Tap: slide', W * 0.165, H - 92);
    ctx.fillText('Tap: jump', W * 0.665, H - 92);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// Racing a bot or friends: your place on the right, and a tag at the screen edge for anyone off-screen.
function drawRaceHUD(r, HUD_R) {
  const st = standings(), place = st.indexOf(r) + 1;
  ctx.textAlign = 'right'; ctx.font = `36px ${GAMEFONT}`; ctx.fillStyle = place === 1 ? COLORS.sodium : '#fff';
  ctx.fillText(ordinal(place), W - HUD_R, 40);
  ctx.font = `700 14px ${FONT}`; ctx.fillStyle = '#f6eedf';
  ctx.fillText(`of ${st.length}  ·  ${r.loot} cash bags`, W - HUD_R, 58);
  let row = 0;
  for (const o of G.runners) {
    if (o === r || !o.alive || o.finished) continue;
    const sx = o.x - (r.x - G.camRX);
    if (sx > 20 && sx < W - 20) continue;
    const ahead = sx >= W - 20, m = Math.round(Math.abs(o.x - r.x) / 40);
    const label = ahead ? `${o.name} +${m} m ▶` : `◀ ${o.name} −${m} m`;
    ctx.font = `700 13px ${FONT}`;
    const tw = ctx.measureText(label).width + 20, y = 126 + row++ * 26;
    const x0 = ahead ? W - HUD_R - tw : 12;
    ctx.textAlign = 'left'; edgeText(label, x0 + 10, y, o.color);
  }
}

// The on-screen dash button (bottom right): tap it, or swipe right. Pips round the rim are charges.
const dashBtn = () => ({ x: W - Math.max(70, hudRight() + 20), y: H - 74, r: 34 });
function drawDashButton(r) {
  const b = dashBtn(), TAU = Math.PI * 2, ready = r.charges > 0, on = r.dashT > 0;
  ctx.save();
  const dp = 1 + (G.dashPop || 0) * 0.35; ctx.translate(b.x, b.y); ctx.scale(dp, dp); ctx.translate(-b.x, -b.y);
  ctx.fillStyle = on ? 'rgba(139,233,255,0.35)' : 'rgba(20,15,34,0.72)';
  ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = ready ? COLORS.sodium : 'rgba(255,255,255,0.2)'; ctx.stroke();
  for (let i = 0; i < r.maxCharges; i++) { // charge pips round the rim, the next one filling up
    const a0 = -Math.PI / 2 + (i - 1) * 0.5 - 0.2, a1 = a0 + 0.4;
    ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 8, a0, a1); ctx.stroke();
    const f = i < r.charges ? 1 : i === r.charges ? r.refill / r.refillT : 0;
    if (f > 0) { ctx.strokeStyle = i < r.charges ? COLORS.sodium : '#ffb54788'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 8, a0, a0 + 0.4 * f); ctx.stroke(); }
  }
  ctx.lineCap = 'butt';
  ctx.fillStyle = ready ? COLORS.sodium : 'rgba(255,255,255,0.3)'; ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(b.x + 4, b.y - 20); ctx.lineTo(b.x - 11, b.y + 3); ctx.lineTo(b.x - 1, b.y + 3); ctx.lineTo(b.x - 5, b.y + 20); ctx.lineTo(b.x + 11, b.y - 4); ctx.lineTo(b.x + 1, b.y - 4); ctx.closePath();
  ctx.stroke(); ctx.fill();
  ctx.restore();
}

function drawProgress(x, y, w, frac, color) {
  ctx.fillStyle = '#100e14aa'; roundRect(x, y, w, 8, 4); ctx.fill();
  ctx.fillStyle = color; roundRect(x, y, Math.max(8, w * frac), 8, 4); ctx.fill();
  ctx.beginPath(); ctx.arc(x + w * frac, y + 4, 6, 0, Math.PI * 2); ctx.fill();
  ctx.font = '15px system-ui'; ctx.textAlign = 'left'; ctx.fillText('🚁', x + w + 6, y + 10);
}

function showToast(text, t = 3, alert = false) { if (G.quiet) return; G.toast = { text, t, max: t, alert }; }

function drawTip() {
  const b = G.tipBanner;
  if (!b || G.mode === 'duo' || G.toast) return;   // one message at a time
  ctx.save();
  ctx.globalAlpha = clamp(b.t, 0, 1); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `600 15px ${FONT}`;
  const tw = Math.min(W - 300, ctx.measureText(b.text).width) + 46, y = H - 28;
  ctx.font = `15px ${GAMEFONT}`; edgeText('TIP', W / 2 - tw / 2 + 16, y + 1, COLORS.cash);
  ctx.font = `600 16px ${FONT}`; edgeText(b.text, W / 2 + 18, y + 1, '#dfffee', W - 340);
  ctx.restore();
}

function drawToast() {
  if (!G.toast) return;
  const { text, t, max, alert } = G.toast;
  const age = max - t, fade = clamp(Math.min(t * 3, (age + 0.05) * 6), 0, 1);
  const radio = text.startsWith('📻'), msg = text.replace(/^📻\s*/, '');
  ctx.save();
  ctx.globalAlpha = fade; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  if (alert) { // FELL! / CAUGHT! stamped in the middle of the screen
    const pop = age < 0.12 ? 0.5 + age / 0.12 * 0.7 : age < 0.24 ? 1.2 - (age - 0.12) / 0.12 * 0.2 : 1;
    ctx.translate(W / 2, G.mode !== 'duo' ? H * 0.34 : H / 2); ctx.rotate(-0.05); ctx.scale(pop, pop);
    ctx.font = `52px ${GAMEFONT}`; ctx.lineWidth = 11; ctx.strokeStyle = '#140f22'; ctx.strokeText(msg.toUpperCase(), 0, 0);
    ctx.fillStyle = '#ff5470'; ctx.fillText(msg.toUpperCase(), 0, 0);
    ctx.font = `20px ${GAMEFONT}`; ctx.lineWidth = 6; ctx.strokeText('−1 ♥', 0, 38); ctx.fillStyle = '#fff'; ctx.fillText('−1 ♥', 0, 38);
    ctx.restore(); return;
  }
  const y = G.mode !== 'duo' ? 92 : H / 2;
  const label = radio ? msg : msg.toUpperCase();
  ctx.font = radio ? `italic 600 16px ${FONT}` : `18px ${GAMEFONT}`;
  const tagW = radio ? 70 : 0, tw = Math.min(W - 140, ctx.measureText(label).width) + 10 + tagW;
  if (radio) {
    const x0 = W / 2 - tw / 2;
    ctx.font = `15px ${GAMEFONT}`; edgeText('HUNTER', x0 + 30, y + 1, '#ff5470');
    ctx.font = `italic 600 18px ${FONT}`; edgeText(label, W / 2 + tagW / 2, y + 1, '#fff', W - 180);
  } else { edgeText(label, W / 2, y + 1, '#fff', W - 160, 5); }
  ctx.restore();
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
    ctx.font = `34px ${GAMEFONT}`; ctx.fillStyle = COLORS.sodium;
    ctx.fillText(`${LEVELS[G.levelIdx].name} cleared!`.toUpperCase(), 28 - (1 - k) * 30, H - bh / 2 + 2);
  }
  ctx.globalAlpha = 1; ctx.textBaseline = 'alphabetic';
}

function render() {
  ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  const in3d = use3d();
  if (in3d) {
    ctx.clearRect(0, 0, W, H);
    view3d.begin(G);
    if (!G.course) { G.atm = atmosphere(0.1); view3d.world.setAtmosphere(G.atm); view3d.renderIdle(G, { W, H }); }
    else if (G.mode !== 'duo') drawLane3D(G.spectate ? (standings().find((o) => o.alive && !o.finished) || me()) : me(), 0, H);
    else { drawLane3D(G.runners[0], 0, H / 2, 120); drawLane3D(G.runners[1], H / 2, H / 2, 120); }
    ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  } else if (!G.course) {
    G.atm = atmosphere(0.1);
    drawSky(ctx, G.time * 80, 0, W, 0, G.time, 0, G.atm);
  } else if (G.mode !== 'duo') {
    drawLane(G.spectate ? (standings().find((o) => o.alive && !o.finished) || me()) : me(), 0, H);
  } else {
    drawLane(G.runners[0], 0, H / 2, 120);
    drawLane(G.runners[1], H / 2, H / 2, 120);
  }
  if (G.atm && !in3d) drawLightGrade(ctx, W, G.atm);
  if (G.atm && G.time - (G.ambT || 0) > 0.5) { // outdoor ambience follows the sky
    G.ambT = G.time; const a = G.atm;
    Ambience.start();
    Ambience.set({ wind: 0.35 + 0.45 * a.rain + 0.2 * (1 - a.sun), rain: a.rain, city: 0.55 - 0.25 * a.rain, birds: a.sun > 0.5 ? (a.T > 0.95 ? 1 : 0.45) : 0, horns: (1 - a.sun) * (1 - a.rain) });
    Ambience.tick();
  }
  if (G.screen === 'play' && !G.demo && G.atm) { // announce the change of sky as the night goes on
    const SKY_LINES = { Evening: 'Night falls', Night: 'Midnight', Storm: 'Storm!', 'Before dawn': 'Rain easing', Dawn: 'Dawn', Morning: 'Sunrise! Almost there' };
    
    G.skyName = G.atm.name;
  } else if (G.screen !== 'play') G.skyName = null;
  drawVignette(ctx, W, 0.5);
  if (G.fin) drawFinaleOverlay(G.fin);
  else drawCineOverlay();
  if (G.course && !G.demo && G.screen !== 'menu' && !G.fin) {
    drawHUD();
    drawTutorial();
    if (!G.tut?.active) { drawCalloutFixed(); drawToast(); drawTip(); }
  }
  if (G.course && !G.demo && G.mode !== 'duo' && !G.spectate && ['play', 'countdown'].includes(G.screen)) {
    const danger = 1 - clamp(me().hunterDist / HUNTER_MAX, 0, 1);
    if (danger > 0.55) { // the Hunter is close: red pulse at the edges
      const a = (danger - 0.55) * 1.4 * (0.6 + 0.4 * Math.sin(G.time * 10));
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
      g.addColorStop(0, 'rgba(255,59,92,0)'); g.addColorStop(1, `rgba(255,59,92,${a})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  }
  if (G.screen === 'countdown') {
    const n = Math.ceil(G.countT), f = G.countT - Math.floor(G.countT);
    ctx.fillStyle = '#0f0d1266'; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(W / 2, H / 2 + 10); const sc = 1 + f * 0.35; ctx.scale(sc, sc);
    ctx.globalAlpha = clamp(f * 2, 0, 1);
    ctx.font = `130px ${GAMEFONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = 14; ctx.strokeStyle = '#140f22'; ctx.strokeText(String(n), 0, 0);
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
  if (TEST_BOT && G.screen === 'play' && !G.tut?.active && me()) autopilot(me());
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
load3d();

// ---------------------------------------------------------------- UI wiring
function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }
function hideAll() { ['menu', 'intro', 'pause', 'result', 'howtoSheet', 'mpSheet', 'stagesSheet', 'settingsSheet', 'missionsSheet', 'shopSheet'].forEach(hide); }
const openSheets = () => ['stagesSheet', 'settingsSheet', 'missionsSheet', 'shopSheet', 'mpSheet', 'howtoSheet'].filter((id) => !$(id).classList.contains('hidden'));

function setButtons(list) {
  const box = $('resultButtons');
  box.innerHTML = '';
  for (const [label, cls, fn, aria] of list) {
    const b = document.createElement('button');
    b.className = `btn gm-btn ${cls}`;
    if (label.startsWith('<svg')) b.innerHTML = label; else b.textContent = label;
    if (aria) b.setAttribute('aria-label', aria);
    b.onclick = fn;
    box.appendChild(b);
  }
}

const LEVEL_BLURB = ['Sunset, domes and kites', 'Night, glass skyscrapers', 'Rain, containers, the sea'];
const starsHTML = (n) => [0, 1, 2].map((k) => `<i class="${k < n ? 'on' : ''}">★</i>`).join('');
const ICON_HOME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7v9h-6v-6H9v6H3z" fill="currentColor"/></svg>';
const ICON_RETRY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a7 7 0 1 1-6.6 4.7l2 .7A5 5 0 1 0 12 7v3L7 6l5-4z" fill="currentColor"/></svg>';

// ---------------------------------------------------------------- shop screen
let shopAdvice = null, adviceKey = '';
function renderShop() {
  const s = shopState(), cash = store.get('rg_cash', 0), stars = totalStars();
  $('shopCash').textContent = cash;
  $('shopItems').innerHTML = SHOP.map((it) => {
    const lv = it.kind === 'upgrade' ? s.upg[it.id] || 0 : s.lives;
    const cost = nextCost(it.id, s), maxed = cost == null;
    const steps = it.kind === 'upgrade' ? it.costs.map((_, k) => `<i class="${k < lv ? 'on' : ''}"></i>`).join('') : `<em>${lv ? `${lv} in your bag` : ''}</em>`;
    const what = maxed ? (it.kind === 'upgrade' ? 'Maxed out' : 'Bag full (3)') : it.desc[it.kind === 'upgrade' ? lv : 0];
    const tip = shopAdvice?.pick === it.id ? ' advised' : '';
    return `<li class="shop-it${tip}"><span class="si" aria-hidden="true">${it.icon}</span>
      <span class="st"><b>${it.name}</b><small>${what}</small><span class="lv">${steps}</span></span>
      ${maxed ? '<span class="sm">✓</span>' : `<button class="sb" data-action="buy" data-id="${it.id}" ${cost > cash ? 'disabled' : ''}>${cost} ₹</button>`}</li>`;
  }).join('');
  $('shopOutfits').innerHTML = SHOP_OUTFITS.map((o) => {
    const own = s.outfits.includes(o.id) || (o.stars && stars >= o.stars);
    const lab = s.equip === o.id ? 'Wearing' : own ? 'Wear' : o.stars ? `${stars}/${o.stars} ★` : `${o.cost} ₹`;
    const off = !own && (o.stars || o.cost > cash);
    return `<button class="so${s.equip === o.id ? ' on' : ''}" data-action="outfit" data-id="${o.id}" ${off ? 'disabled' : ''}>
      <span class="sw" style="--c:${o.color}"></span><b>${o.name}</b><small>${lab}</small></button>`;
  }).join('');
  const A = shopAdvice;
  $('shopAdvice').innerHTML = !A ? '<span class="ah">🧠 The Hunter is sizing you up…</span>'
    : !A.pick ? `<span class="ah">🧠 ${esc(A.why)}</span>`
    : `<span class="ah">🧠 Buy <b>${esc(itemById(A.pick)?.name || A.pick)}</b>. ${esc(A.why)}</span><small>${A.source === 'ai' ? `Advice by ${esc(A.ai || 'AI')}` : 'Advice by the game\u2019s rules (AI offline)'} · upgrades work in solo runs</small>`;
}
async function loadShopAdvice() {
  const s = shopState(), cash = store.get('rg_cash', 0);
  const key = JSON.stringify([s.upg, s.lives, cash]);
  if (key === adviceKey && shopAdvice) return;
  adviceKey = key; shopAdvice = null; renderShop();
  try {
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch('/api/shop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profile: store.get('rg_profile', null), owned: { upg: s.upg, lives: s.lives }, cash }), signal: ctrl.signal });
    clearTimeout(tm);
    if (res.ok) shopAdvice = await res.json();
  } catch { /* offline: no advice line */ }
  if (!shopAdvice) shopAdvice = { source: 'rules', pick: null, why: 'Spend your cash on what you trip over most.' };
  if (!$('shopSheet').classList.contains('hidden')) renderShop();
}
function openShop() { renderShop(); show('shopSheet'); loadShopAdvice(); }
function buyItem(id) {
  const s = shopState(), cash = store.get('rg_cash', 0), it = itemById(id), cost = nextCost(id, s);
  if (!it || cost == null || cost > cash) return;
  store.set('rg_cash', cash - cost);
  if (it.kind === 'upgrade') s.upg[id] = (s.upg[id] || 0) + 1; else s.lives = (s.lives || 0) + 1;
  saveShop(s); play('coin');
  refreshMenu(); renderShop(); loadShopAdvice();
}
function pickOutfit(id) {
  const s = shopState(), o = SHOP_OUTFITS.find((x) => x.id === id), cash = store.get('rg_cash', 0);
  if (!o) return;
  const own = s.outfits.includes(id) || (o.stars && totalStars() >= o.stars);
  if (!own) { if (o.stars || o.cost > cash) return; store.set('rg_cash', cash - o.cost); s.outfits = [...s.outfits, id]; play('coin'); }
  s.equip = id; saveShop(s);
  refreshMenu(); renderShop();
}

function refreshMenu() {
  $('bestScore').textContent = store.get('rg_best', 0);
  $('cashTotal').textContent = store.get('rg_cash', 0);
  $('profileName').textContent = String(store.get('rg_name', '') || 'Runner').slice(0, 14);
  const unlocked = store.get('rg_unlocked', 0), stars = store.get('rg_stars', {});
  chosenLevel = Math.min(chosenLevel, unlocked);
  document.querySelectorAll('.lvl').forEach((c) => {
    const i = Number(c.dataset.level);
    c.disabled = i > unlocked;
    c.setAttribute('aria-checked', String(i === chosenLevel));
    c.querySelector('small').textContent = i > unlocked ? `🔒 Beat stage ${i} to unlock` : '';
    const ls = c.querySelector('.gm-lstars'); if (ls) ls.innerHTML = starsHTML(stars[i] || 0);
  });
  $('starTotal').textContent = Object.values(stars).reduce((a, b) => a + b, 0);
  $('playStage').textContent = `${unlocked + 1} of 3 stages open`;
  syncAudioButtons();
  syncCtrl();
  renderMissionBadge();
  loadMissions();
}
function syncCtrl() { document.querySelectorAll('[data-ctrl]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.ctrl === G.ctrl))); }

function syncAudioButtons() {
  document.querySelectorAll('[data-toggle]').forEach((b) => b.setAttribute('aria-pressed', String(!!settings[b.dataset.toggle])));
}
function toggleSetting(key) {
  setSetting(key, !settings[key]);
  syncAudioButtons();
  if (key === 'view3d') { if (settings.view3d) load3d(); else document.body.classList.remove('three'); }
  if (key === 'voice' && settings.voice) Voice.say('Radio on.', 'driver');
  Sfx.ui();
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function renderBrainLog() {
  const box = $('brainLog');
  if (!G.brain.length) { box.innerHTML = '<p class="meta">The Hunter has not made a decision yet. Run the first section.</p>'; return; }
  const who = (e) => (e.source === 'ai' || e.source === 'claude' ? esc(e.ai || e.model) : e.source === 'fallback' ? 'Rule-based fallback' : 'Offline, on this device');
  box.innerHTML = G.brain.slice(0, 4).map((e) => `
    <div class="entry ${e.source === 'ai' || e.source === 'claude' ? '' : 'off'}">
      <div class="head">Section ${e.idx}<span>${who(e)}${e.ms != null ? `, ${e.ms} ms` : ''}</span></div>
      <div class="meta">Saw <b>${esc(e.situations.join(', ') || 'no mistakes')}</b>, looked up <b>${esc((e.retrieved.sections || []).join(', '))}</b>, chose <b>${esc(e.sectionId)}</b> at speed <b>${e.hunterSpeed}/10</b>${e.errors.length ? `, validator fixed ${e.errors.length}` : ''}</div>
      <div class="say">“${esc(e.taunt)}”</div>
      ${e.reasoning ? `<div class="meta">${esc(e.reasoning)}</div>` : ''}
    </div>`).join('');
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-action],[data-level],[data-toggle]');
  if (!t) return;
  unlock();
  if (G.screen === 'menu' && Music.mode === 'off') Music.play('menu');
  if (t.dataset.toggle) { toggleSetting(t.dataset.toggle); return; }
  if (t.dataset.level != null) { chosenLevel = Number(t.dataset.level); Sfx.select(); refreshMenu(); if (G.demo) G.levelIdx = chosenLevel; const lv = chosenLevel; setTimeout(() => { hide('stagesSheet'); if (G.screen === 'menu') startGame('solo', lv); }, 220); return; }
  const a = t.dataset.action;
  Sfx.ui();
  if (a === 'howto') { show('howtoSheet'); return; }
  if (a === 'closeHowto') { hide('howtoSheet'); return; }
  if (a === 'replayTutorial') { localStorage.removeItem('rg_tut_done'); hide('howtoSheet'); hide('settingsSheet'); return; }
  if (a === 'settings') { show('settingsSheet'); return; }
  if (a === 'stages') { show('stagesSheet'); return; }
  if (a === 'closeSheet') { hide('stagesSheet'); hide('settingsSheet'); hide('missionsSheet'); hide('shopSheet'); return; }
  if (a === 'shop') { openShop(); return; }
  if (a === 'buy') { buyItem(t.dataset.id); return; }
  if (a === 'outfit') { pickOutfit(t.dataset.id); return; }
  if (a === 'missions') { renderMissions(); show('missionsSheet'); return; }
  if (a === 'ctrl') { G.ctrl = t.dataset.ctrl === 'zones' ? 'zones' : 'swipe'; localStorage.setItem('rg_controls', G.ctrl); syncCtrl(); return; }
  if (mpAction(a, t)) return;
  if (a === 'introBack') { introBack(); return; }
  if (a === 'solo') startGame('solo', chosenLevel);
  else if (a === 'resume') resume();
  else if (a === 'restart' && G.mode !== 'online') { G.score = G.levelStartScore; if (G.mode === 'solo') G.lives = Math.max(G.lives, 1); startLevel(G.levelIdx); }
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
  if (!el) return; // the home screen no longer shows the Hunter's lines
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // one whole line at a time, swapped with a quick fade (no typing effect)
  let line = 0;
  el.style.transition = reduce ? 'none' : 'opacity .3s'; el.textContent = TICKER[0];
  setInterval(() => {
    if (G.screen !== 'menu') return;
    line = (line + 1) % TICKER.length;
    el.style.opacity = '0';
    setTimeout(() => { el.textContent = TICKER[line]; el.style.opacity = '1'; }, 300);
  }, 4800);
}());

// First touch anywhere turns the sound on (browsers block audio until then).
addEventListener('pointerdown', () => { unlock(); if (G.screen === 'menu' && Music.mode === 'off') Music.play('menu'); }, { once: true });

startDemo();
refreshMenu();

// ---------------------------------------------------------------- multiplayer
// Race a bot, split screen on one device, or an online room for up to 4 friends.
// Online: the host's game builds the course (with the AI Hunter) and shares every piece, so all
// players run the same rooftops. Each phone runs its own thief and sends where it is 15 times a
// second; the others are drawn from those updates.
let raceSeq = 0, mpView = null, mpData = {}, standT = 0;
G.botLevel = store.get('rg_bot', 'normal');
const myName = () => String(store.get('rg_name', '') || 'Runner').slice(0, 14);

function sendState() {
  const r = me();
  if (!room || !r || !G.net) return;
  const f = (r.onGround ? 1 : 0) | (r.slideT > 0 ? 2 : 0) | (r.dashT > 0 ? 4 : 0) | (r.alive ? 8 : 0) | (r.finished ? 16 : 0) | (r.stumbleT > 0 ? 32 : 0);
  room.broadcast({ t: 'st', rid: G.net.rid, s: G.me, x: Math.round(r.x), y: Math.round(r.y), vy: Math.round(r.vy), f, fl: r.flipT >= 0 ? +r.flipT.toFixed(2) : -1, h: Math.round(r.hunterDist), l: r.lives, lo: r.loot });
}

function applyState(msg) {
  const r = G.runners[msg.s];
  if (!r?.remote || msg.rid !== G.net?.rid) return;
  const now = performance.now(), n = r.net;
  const vx = n ? clamp((msg.x - n.x) / Math.max(0.03, (now - n.at) / 1000), 0, 1400) : G.course.speed;
  r.net = { ...msg, at: now, vx: n ? n.vx + (vx - n.vx) * 0.5 : vx };
  if (!n || Math.abs(msg.x - r.x) > 400) { r.x = msg.x; r.y = msg.y; r.path = []; } // first update, or a respawn
  r.alive = !!(msg.f & 8); r.finished = !!(msg.f & 16); r.lives = msg.l; r.loot = msg.lo; r.hunterDist = msg.h;
  if (G.standingsOpen && now - standT > 400) { standT = now; renderStandings(); }
}

// Smoothly follows the last update, guessing ahead by the time it took to arrive.
function updateRemote(r, dt) {
  const n = r.net;
  if (!n) return;
  const age = Math.min(0.2, (performance.now() - n.at) / 1000);
  const air = !(n.f & 1);
  const tx = n.x + (r.finished ? 0 : n.vx * age);
  r.x += (tx - r.x) * Math.min(1, dt * 10);
  r.rankX = tx; // place in the race uses the best guess of where they are now, not the smoothed drawing
  const ty = air ? n.y + n.vy * age + 0.5 * PHYS.G * age * age : n.y;
  r.y += (ty - r.y) * Math.min(1, dt * 16);
  r.onGround = !air; r.vy = n.vy + (air ? PHYS.G * age : 0);
  r.slideT = n.f & 2 ? 0.2 : 0; r.dashT = n.f & 4 ? 0.2 : 0; r.stumbleT = n.f & 32 ? 0.1 : 0;
  r.flipT = n.fl >= 0 ? Math.min(FLIP_T - 0.01, n.fl + age) : -1;
  r.airT = air ? r.airT + dt : 0;
  r.path.push([r.x, r.y, air ? 1 : 0, r.slideT > 0 ? 1 : 0, 0]);
  if (r.path.length > 400) r.path.splice(0, 100);
}

function onlineIntro(i) {
  const lvl = LEVELS[i];
  G.screen = 'intro';
  hideAll();
  $('introKicker').textContent = `Online race, ${G.runners.length} players`;
  $('introTitle').textContent = lvl.name;
  $('introWorld').textContent = lvl.tag;
  document.body.dataset.world = ['bazaar', 'glass', 'harbour'][i] || 'bazaar';
  $('introTaunt').textContent = room?.isHost ? 'The Hunter is picking the rooftops…' : 'Waiting for the host…';
  renderIntroMissions(0);
  $('introMemory').textContent = `Racing: ${G.runners.map((r) => r.name).join(', ')}. First to the helicopter wins.`;
  $('introTip').textContent = '';
  $('introSource').textContent = 'online';
  $('introSource').className = 'badge';
  const btn = $('startBtn');
  btn.disabled = true; btn.textContent = 'Get ready';
  show('intro');
  if (!room?.isHost) return;
  const token = G.token;
  requestChunk().then(() => {
    if (token !== G.token) return;
    ensureCourse(); // shares the first AI-picked section before the start signal
    $('introTaunt').textContent = `“${G.lastTaunt}”`;
    setTimeout(() => { if (token !== G.token) return; room?.broadcast({ t: 'go', rid: G.net.rid }); beginPlay(); }, 900);
  });
}

// You crossed the line or ran out of lives: tell the room, then watch the race and the standings.
function onlineDone(r) {
  if (G.spectate) return;
  G.spectate = true;
  sendState();
  if (r.finished) {
    const fin = { s: r.i, t: G.levelTime };
    if (room?.isHost) hostFinish(fin); else room?.broadcast({ t: 'fin', rid: G.net.rid, s: fin.s, time: fin.t });
  }
  $('pauseBtn').classList.add('hidden');
  setTimeout(showStandings, r.finished ? 1000 : 800);
}

function hostFinish(fin) {
  if (!G.order.some((o) => o.s === fin.s)) G.order.push({ s: fin.s, t: fin.t });
  room?.broadcast({ t: 'order', rid: G.net.rid, order: G.order });
  if (G.standingsOpen) renderStandings();
}

function showStandings() {
  if (G.mode !== 'online' || !G.spectate || !G.net) return;
  G.standingsOpen = true;
  renderStandings();
  if (room?.isHost) {
    const btns = [['Race again', 'go', () => hostStartRace(G.levelIdx)]];
    if (G.levelIdx < LEVELS.length - 1) btns.push(['Next rooftop', '', () => hostStartRace(G.levelIdx + 1)]);
    btns.push(['Back to lobby', '', backToLobby]);
    setButtons(btns);
  } else setButtons([['Leave room', '', toMenu]]);
  show('result');
  Music.play('menu');
}

function renderStandings() {
  const st = standings(), mine = me();
  const done = G.runners.every((r) => r.finished || !r.alive || r.left);
  const place = st.indexOf(mine) + 1;
  $('resultKicker').textContent = `Online race, ${LEVELS[G.levelIdx].name}`;
  $('resultTitle').textContent = !done
    ? (mine.finished ? `You escaped: ${ordinal(place)} so far` : 'Caught! Watching the race')
    : mine.finished && place === 1 ? 'You win!' : `You came ${ordinal(place)}`;
  const status = (r) => {
    const o = G.order.find((x) => x.s === r.i);
    if (o) return `escaped in ${o.t.toFixed(2)} s`;
    if (r.left) return 'left the room';
    return r.alive ? `running, ${Math.round(r.x / 40)} m` : `caught at ${Math.round(r.x / 40)} m`;
  };
  $('resultBody').innerHTML = `<ol class="standings">${st.map((r, k) => `<li style="--c:${r.color}"><span class="pl">${ordinal(k + 1)}</span><b>${esc(r.name)}${r === mine ? ' (you)' : ''}</b><span>${status(r)}</span></li>`).join('')}</ol>
    <p class="mp-note">${done ? (room?.isHost ? 'Everyone is done. Start the next race when you are ready.' : 'Everyone is done. The host starts the next race.') : 'Standings update live while the others finish.'}</p>`;
}

function backToLobby() {
  if (!room) { toMenu(); return; }
  lobby.racing = false; syncLobby();
  toMenu(true);
  openSheet('lobby');
}

function hostStartRace(level) {
  if (!room?.isHost || !lobby) return;
  const players = lobby.players.slice(0, 4).map((p) => ({ id: p.id, name: p.name }));
  if (players.length < 2) { backToLobby(); return; }
  lobby.level = level; lobby.racing = true; syncLobby();
  const intro = repairChunk(retrieveChunks({ focus: 'intro', k: 1 })[0], LEVELS[level].speed).chunk;
  const msg = { t: 'start', rid: `${room.code}-${++raceSeq}`, level, players, intro };
  room.broadcast(msg);
  startOnline(msg);
}

function startOnline(msg) {
  const seat = msg.players.findIndex((p) => p.id === room?.myId);
  if (seat < 0) return;
  G.net = { players: msg.players, rid: msg.rid, intro: msg.intro };
  G.me = seat;
  G.standingsOpen = false;
  hide('mpSheet');
  startGame('online', msg.level);
}

function syncLobby() {
  if (!room?.isHost || !lobby) return;
  room.broadcast({ t: 'lobby', lobby });
  if (mpView === 'lobby' && !$('mpSheet').classList.contains('hidden')) renderSheet();
}

function onNet(msg, from) {
  const host = room?.isHost;
  switch (msg.t) {
    case 'hello': // a friend walked into the room
      if (!host || !lobby) return;
      if (!lobby.players.some((p) => p.id === from)) lobby.players.push({ id: from, name: String(msg.name || 'Runner').slice(0, 14) });
      syncLobby();
      Sfx.select();
      return;
    case 'lobby':
      if (host) return;
      lobby = msg.lobby;
      if (mpView === 'lobby' && !$('mpSheet').classList.contains('hidden')) renderSheet();
      return;
    case 'start':
      if (!host) startOnline(msg);
      return;
    case 'chunk':
      if (host || msg.rid !== G.net?.rid || G.mode !== 'online') return;
      G.queue.push(msg);
      ensureCourse();
      return;
    case 'ai':
      if (host || msg.rid !== G.net?.rid) return;
      G.strategy = msg.strategy; G.aiSource = msg.src; G.lastTaunt = msg.taunt; G.lastTip = msg.tip;
      if (G.screen === 'intro') $('introTaunt').textContent = `“${msg.taunt}”`;
      if (G.screen === 'play' && !G.spectate) { if (msg.tip) G.tipBanner = { text: msg.tip, t: 6 }; }
      return;
    case 'go':
      if (!host && msg.rid === G.net?.rid && G.screen === 'intro') beginPlay();
      return;
    case 'st':
      if (host) { if (G.net?.players[msg.s]?.id !== from) return; room.broadcast(msg, from); } // pass it on to the others
      applyState(msg);
      return;
    case 'fin':
      if (host && msg.rid === G.net?.rid && G.net.players[msg.s]?.id === from) hostFinish({ s: msg.s, t: Number(msg.time) || G.levelTime });
      return;
    case 'order':
      if (!host && msg.rid === G.net?.rid) { G.order = msg.order; if (G.standingsOpen) renderStandings(); }
      return;
    case 'left':
      if (!host && msg.rid === G.net?.rid) markLeft(msg.s);
      return;
    case 'full':
      leaveRoom();
      openSheet('friends', { err: 'That room is full (4 players).' });
      return;
  }
}

function markLeft(seat) {
  const r = G.runners[seat];
  if (!r || G.mode !== 'online') return;
  r.left = true; r.alive = false;
  if (G.screen === 'play' && !G.spectate) showToast(`${r.name} left the race`, 2);
  if (G.standingsOpen) renderStandings();
}

function hostLeave(id) {
  if (!lobby) return;
  const p = lobby.players.find((x) => x.id === id);
  lobby.players = lobby.players.filter((x) => x.id !== id);
  syncLobby();
  const seat = G.net?.players.findIndex((x) => x.id === id) ?? -1;
  if (seat >= 0 && G.mode === 'online') { markLeft(seat); room?.broadcast({ t: 'left', rid: G.net.rid, s: seat }); }
  else if (p && mpView === 'lobby') showToast(`${p.name} left`, 2);
}

function newRoom() {
  return new Room({
    onMessage: onNet,
    onLeave: hostLeave,
    onClosed: (why) => { const inRace = G.mode === 'online' && G.screen !== 'menu'; toMenu(); openSheet('friends', { err: inRace ? `${why} The race ended.` : why }); },
    onError: (text) => { if (mpView === 'lobby') { mpData.err = text; renderSheet(); } },
  });
}

function leaveRoom() {
  if (room) room.close();
  room = null; lobby = null;
  if (G.mode === 'online') { G.net = null; G.mode = 'solo'; }
  G.standingsOpen = false;
}

function saveName() {
  const v = $('mpName')?.value.trim().replace(/\s+/g, ' ').slice(0, 14);
  if (v) store.set('rg_name', v);
}

async function createRoom() {
  saveName();
  openSheet('busy', { title: 'Creating a room' });
  const mine = room = newRoom();
  try {
    const code = await mine.host();
    if (room !== mine) return; // cancelled while connecting
    lobby = { code, level: chosenLevel, players: [{ id: room.myId, name: myName() }], racing: false };
    openSheet('lobby');
  } catch (e) {
    if (room !== mine) return;
    leaveRoom();
    openSheet('friends', { err: e.message });
  }
}

async function joinRoom(raw) {
  const code = cleanCode(raw);
  if (code.length !== 4) { openSheet('friends', { err: 'Room codes have 4 characters.', code }); return; }
  saveName();
  openSheet('busy', { title: `Joining room ${code}` });
  const mine = room = newRoom();
  try {
    await mine.join(code);
    if (room !== mine) return;
    lobby = { code, level: 0, players: [], racing: false };
    room.broadcast({ t: 'hello', name: myName() });
    openSheet('lobby');
  } catch (e) {
    if (room !== mine) return;
    leaveRoom();
    openSheet('friends', { err: e.message, code });
  }
}

async function shareInvite(btn) {
  const url = `${location.origin}${location.pathname}?room=${lobby.code}`;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Rooftop Getaway', text: `Race me on the rooftops! Room ${lobby.code}`, url });
    else { await navigator.clipboard.writeText(url); btn.textContent = 'Link copied'; setTimeout(() => { btn.textContent = 'Share invite link'; }, 1600); }
  } catch { /* closed the share sheet */ }
}

function openSheet(view, data = {}) {
  mpView = view; mpData = data;
  hide('howtoSheet');
  renderSheet();
  show('mpSheet');
}

function renderSheet() {
  const card = $('mpCard'), d = mpData;
  const lvlName = (i) => esc(LEVELS[i]?.name || '');
  if (mpView === 'bot') {
    card.innerHTML = `<h2>Race a bot</h2>
      <p class="mp-lead">Same rooftops, same Hunter. First to the helicopter wins.</p>
      <div class="mp-choices" role="radiogroup" aria-label="Bot skill">${Object.entries(BOT_LEVELS).map(([k, b]) => `
        <button class="mp-choice" data-action="pickBot" data-bot="${k}" role="radio" aria-checked="${k === G.botLevel}"><b>${b.name}</b><small>${b.blurb}</small></button>`).join('')}
      </div>
      <p class="mp-blurb">${esc(BOT_LEVELS[G.botLevel]?.blurb || '')}</p>
      <div class="row"><button class="btn go" data-action="botStart">Start race</button><button class="btn ghost" data-action="mpClose">Back</button></div>`;
  } else if (mpView === 'friends') {
    card.innerHTML = `<h2>Play with friends</h2>
      <div class="mp-split">
        <section>
          <h3>Online room</h3>
          <label class="mp-field">Your name<input id="mpName" maxlength="14" value="${esc(myName())}" autocomplete="nickname" enterkeyhint="done"></label>
          <button class="btn go" data-action="roomCreate">Create a room</button>
          <div class="mp-join"><input id="mpCode" maxlength="4" placeholder="CODE" aria-label="Room code" value="${esc(d.code || '')}" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="go"><button class="btn" data-action="roomJoin">Join</button></div>
          ${d.err ? `<p class="mp-err" role="alert">${esc(d.err)}</p>` : ''}
        </section>
        <section>
          <h3>Same device</h3>
          <p>Split screen for two. Left half is player 1, right half is player 2: tap the top to jump, the bottom to slide. Keyboard: W/S and ↑/↓.</p>
          <button class="btn" data-action="duoStart">Play split screen</button>
        </section>
      </div>
      <div class="row"><button class="btn ghost" data-action="mpClose">Back</button></div>`;
  } else if (mpView === 'busy') {
    card.innerHTML = `<h2>${esc(d.title)}</h2><p class="mp-lead mp-busy">Connecting…</p>
      <div class="row"><button class="btn ghost" data-action="roomLeave">Cancel</button></div>`;
  } else if (mpView === 'lobby' && lobby) {
    const host = room?.isHost, n = lobby.players.length;
    const list = n ? lobby.players.map((p, k) => `<li style="--c:${SLOTS[k]?.color || '#fff'}"><i></i><b>${esc(p.name)}</b>${p.id === room?.myId ? ' <small>you</small>' : ''}${k === 0 ? ' <small>host</small>' : ''}</li>`).join('') : '<li><i></i>Connecting…</li>';
    card.innerHTML = `<div class="mp-head"><h2>Room <span class="mp-code">${esc(lobby.code)}</span></h2><button class="btn ghost" data-action="copyInvite">Share invite link</button></div>
      <p class="mp-lead">Friends join with this code, or with the invite link. Up to 4 players.</p>
      <ul class="mp-players">${list}</ul>
      ${host ? `<div class="mp-levels" role="radiogroup" aria-label="Rooftop">${LEVELS.map((l, k) => `<button class="mp-chip" data-action="lobbyLevel" data-lvl="${k}" role="radio" aria-checked="${k === lobby.level}">${esc(l.name)}</button>`).join('')}</div>
        <div class="row"><button class="btn go" data-action="roomStart" ${n < 2 ? 'disabled' : ''}>${n < 2 ? 'Waiting for friends…' : `Start race (${n} players)`}</button><button class="btn ghost" data-action="roomLeave">Leave</button></div>`
      : `<p class="mp-note">Rooftop: <b>${lvlName(lobby.level)}</b>. ${lobby.racing ? 'A race is on: you join the next one.' : 'Waiting for the host to start…'}</p>
        <div class="row"><button class="btn ghost" data-action="roomLeave">Leave</button></div>`}
      ${d.err ? `<p class="mp-err" role="alert">${esc(d.err)}</p>` : ''}`;
  }
}

// Menu and sheet buttons for multiplayer. Returns true when it handled the click.
function mpAction(a, t) {
  switch (a) {
    case 'botMenu': openSheet('bot'); return true;
    case 'friendsMenu': openSheet('friends'); return true;
    case 'mpClose': hide('mpSheet'); mpView = null; return true;
    case 'pickBot': G.botLevel = t.dataset.bot; store.set('rg_bot', G.botLevel); Sfx.select(); renderSheet(); return true;
    case 'botStart': hide('mpSheet'); startGame('bot', chosenLevel); return true;
    case 'duoStart': hide('mpSheet'); startGame('duo', chosenLevel); return true;
    case 'roomCreate': createRoom(); return true;
    case 'roomJoin': joinRoom($('mpCode')?.value); return true;
    case 'roomLeave': leaveRoom(); openSheet('friends'); return true;
    case 'roomStart': hostStartRace(lobby?.level ?? chosenLevel); return true;
    case 'lobbyLevel': if (lobby && room?.isHost) { lobby.level = Number(t.dataset.lvl); syncLobby(); Sfx.select(); } return true;
    case 'copyInvite': if (lobby) shareInvite(t); return true;
  }
  return false;
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || $('mpSheet').classList.contains('hidden')) return;
  if (e.target.id === 'mpCode') joinRoom(e.target.value);
  else if (e.target.id === 'mpName') e.target.blur();
});
document.addEventListener('input', (e) => { if (e.target.id === 'mpCode') e.target.value = cleanCode(e.target.value); });

// An invite link (?room=CODE) opens the join screen with the code filled in.
{
  const q = new URLSearchParams(location.search), code = cleanCode(q.get('room'));
  if (code.length === 4) {
    q.delete('room');
    history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : ''));
    openSheet('friends', { code });
  }
}

// Debug hook for testing in the browser console.
window.__rg = { G, act, render };

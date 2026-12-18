// The city: sky, parallax skyline, rooftops and their props, obstacles, cash, the helicopter, weather.
// Everything is drawn in code (no image files). Background props stay dim so the things
// you must react to (crates, barriers, neon signs, cash) are the brightest shapes on screen.

const H = 540, TAU = Math.PI * 2;
const LH = H + 120;           // skyline layer height (extra room for the vertical camera)

// Three different worlds, one per level. `world` picks the skyline, building fronts, rooftop
// objects, what is in the gaps and the foreground; the colours below tint them.
export const THEMES = [
  { // Old City Bazaar: sunset over domes, minarets, painted plaster houses, laundry and kites
    world: 'bazaar', name: 'Old City Bazaar',
    sky: ['#0b0820', '#251a4e', '#5b3370'], horizon: '255,154,90', moon: '#fff1cf', cloud: '255,170,150',
    layers: ['#4a2a4f', '#3a1f3f', '#28142d'], win: ['#ffd27a', '#ffb35c', '#ffc98f'], tv: '#7fd8ff',
    facade: ['#6a3341', '#235a60', '#7a5526', '#553266', '#34467a', '#7a3d2a'], rim: '#ffb98a', weather: 'dust',
  },
  { // Glass Tower District: night among glass skyscrapers, LED crowns, fog, traffic far below
    world: 'glass', name: 'Glass Tower District',
    sky: ['#040918', '#0d2149', '#285585'], horizon: '95,208,255', moon: '#e6f4ff', cloud: '150,200,255',
    layers: ['#1a3358', '#12264a', '#0b1a35'], win: ['#c4f4ff', '#8fe3ff', '#ffe9a8'], tv: '#b28cff',
    facade: ['#0f2b47', '#123553', '#0c2440', '#173f63'], rim: '#86ccff', weather: 'fog',
  },
  { // Storm Harbour: rain on the docks, stacked shipping containers, cranes, the sea and a lighthouse
    world: 'harbour', name: 'Storm Harbour',
    sky: ['#08030e', '#270c2b', '#6e1c45'], horizon: '255,150,120', moon: '#ffe0ec', cloud: '170,150,190',
    layers: ['#2b2a3d', '#1f1f30', '#151522'], win: ['#ffd9a0', '#ff9f6e', '#ffe7c4'], tv: '#6fe7ff',
    facade: ['#9a3328', '#1f5486', '#2f7044', '#bd6a23', '#5d6470', '#7d2f5c', '#b8982a'], rim: '#ffd2a8', weather: 'rain',
  },
];
export const worldOf = (li) => (THEMES[li] || THEMES[0]).world;

// ---------------------------------------------------------------- time of day
// The whole getaway runs from dusk to sunrise: level 1 goes dusk -> night, level 2 night -> storm,
// level 3 storm -> dawn -> morning, so you reach the helicopter as the sun comes up.
// atmosphere(T) blends these keys for T in 0..1 (see timeOfDay for how a level maps onto T).
const SKY_KEYS = [
  { T: 0.00, name: 'Dusk', sky: ['#1a1240', '#5a3a7a', '#f08a5d'], hz: '255,150,90', cloud: '255,170,150', cloudA: 0.18, stars: 0.12, moon: 0.35, sun: 0.9, sunY: 0.95, rain: 0, fog: 0, dust: 1, warm: 0.25, cool: 0, light: [255, 150, 90, 0.16] },
  { T: 0.16, name: 'Evening', sky: ['#0b0820', '#251a4e', '#5b3370'], hz: '255,154,90', cloud: '186,160,255', cloudA: 0.13, stars: 0.75, moon: 1, sun: 0, sunY: 1.1, rain: 0, fog: 0, dust: 0.7, warm: 0.05, cool: 0, light: [0, 0, 0, 0] },
  { T: 0.34, name: 'Night', sky: ['#040918', '#0d2149', '#285585'], hz: '95,208,255', cloud: '150,200,255', cloudA: 0.13, stars: 1, moon: 1, sun: 0, sunY: 1.1, rain: 0, fog: 0.7, dust: 0.1, warm: 0, cool: 0.08, light: [0, 0, 0, 0] },
  { T: 0.48, name: 'Storm', sky: ['#07060e', '#1b1530', '#3a2b4c'], hz: '160,140,220', cloud: '110,100,140', cloudA: 0.42, stars: 0, moon: 0.1, sun: 0, sunY: 1.1, rain: 1, fog: 0.3, dust: 0, warm: 0, cool: 0.12, light: [60, 60, 110, 0.2] },
  { T: 0.70, name: 'Storm', sky: ['#08030e', '#270c2b', '#6e1c45'], hz: '255,79,139', cloud: '150,100,140', cloudA: 0.38, stars: 0, moon: 0.1, sun: 0, sunY: 1.1, rain: 1, fog: 0.2, dust: 0, warm: 0, cool: 0.08, light: [70, 40, 90, 0.18] },
  { T: 0.80, name: 'Before dawn', sky: ['#100c2a', '#3b2a5e', '#8a4a6a'], hz: '255,140,150', cloud: '200,150,190', cloudA: 0.22, stars: 0.35, moon: 0.5, sun: 0, sunY: 1.05, rain: 0.15, fog: 0.4, dust: 0, warm: 0.06, cool: 0.05, light: [0, 0, 0, 0] },
  { T: 0.90, name: 'Dawn', sky: ['#2d3b7c', '#c46a8a', '#ffb37a'], hz: '255,180,120', cloud: '255,190,170', cloudA: 0.32, stars: 0.05, moon: 0.15, sun: 1, sunY: 0.88, rain: 0, fog: 0.5, dust: 0.4, warm: 0.3, cool: 0, light: [255, 170, 120, 0.22] },
  { T: 1.00, name: 'Morning', sky: ['#4c8fd6', '#9cc7ec', '#ffe3b8'], hz: '255,230,190', cloud: '255,255,255', cloudA: 0.5, stars: 0, moon: 0, sun: 1, sunY: 0.28, rain: 0, fog: 0.15, dust: 0.3, warm: 0.12, cool: 0.38, light: [255, 240, 215, 0.34] },
];
const hexToArr = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mixHex = (a, b, t) => { const A = hexToArr(a), B = hexToArr(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };
const mixRgb = (a, b, t) => { const A = a.split(',').map(Number), B = b.split(',').map(Number); return A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(','); };
export function atmosphere(T) {
  T = Math.max(0, Math.min(1, T));
  let i = 0; while (i < SKY_KEYS.length - 2 && T > SKY_KEYS[i + 1].T) i++;
  const A = SKY_KEYS[i], B = SKY_KEYS[i + 1];
  const k = Math.max(0, Math.min(1, (T - A.T) / (B.T - A.T || 1)));
  const m = (key) => A[key] + (B[key] - A[key]) * k;
  return {
    T, name: k < 0.5 ? A.name : B.name,
    sky: A.sky.map((c, j) => mixHex(c, B.sky[j], k)), hz: mixRgb(A.hz, B.hz, k), cloud: mixRgb(A.cloud, B.cloud, k),
    cloudA: m('cloudA'), stars: m('stars'), moon: m('moon'), sun: m('sun'), sunY: m('sunY'), rain: m('rain'), fog: m('fog'), dust: m('dust'),
    warm: m('warm'), cool: m('cool'), light: A.light.map((v, j) => v + (B.light[j] - v) * k),
  };
}
// where each level sits on the dusk-to-sunrise timeline
const LEVEL_SPAN = [[0, 0.15], [0.17, 0.42], [0.46, 1]];
export const timeOfDay = (li, progress) => { const [a, b] = LEVEL_SPAN[li] || LEVEL_SPAN[0]; return a + (b - a) * Math.max(0, Math.min(1, progress)); };

// ---------------------------------------------------------------- helpers
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rnd = (s, a = 0, b = 0) => mulberry(s * 9973 + a * 131 + b * 7919 + 17)();
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function glow(ctx, x, y, r, rgb, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return `${n >> 16},${(n >> 8) & 255},${n & 255}`; };

// ---------------------------------------------------------------- skyline layers (pre-rendered)
function makeLayer(seed, base, wins, minH, maxH, density, near, world = 'bazaar', layerNo = 0) {
  if (world === 'glass') return makeGlassLayer(seed, base, wins, minH, maxH, density, near);
  if (world === 'harbour') return makeHarbourLayer(seed, base, wins, layerNo);
  const c = document.createElement('canvas');
  c.width = 1400; c.height = LH;
  const g = c.getContext('2d');
  const r = mulberry(seed);
  c.beacons = [];
  let x = -10;
  while (x < 1400) {
    const w = 46 + r() * 120, h = minH + r() * (maxH - minH), y = LH - h;
    g.fillStyle = base;
    g.fillRect(x, y, w, h + 1);
    const top = r();
    if (top < 0.12) { const sw = w * (0.4 + r() * 0.3); g.fillRect(x + (w - sw) / 2, y - h * 0.1, sw, h * 0.1 + 1); }
    else if (top < 0.3) { // onion dome with a finial
      const cx = x + w / 2, rw = Math.min(30, w * 0.3);
      g.beginPath(); g.moveTo(cx - rw, y + 1); g.bezierCurveTo(cx - rw * 1.5, y - rw * 1.1, cx - rw * 0.2, y - rw * 1.3, cx, y - rw * 1.9);
      g.bezierCurveTo(cx + rw * 0.2, y - rw * 1.3, cx + rw * 1.5, y - rw * 1.1, cx + rw, y + 1); g.fill();
      g.fillRect(cx - 1, y - rw * 1.9 - 10, 2, 11);
    } else if (top < 0.42) { // minaret: tall thin tower, balcony, small dome
      const mx = x + w * (0.2 + r() * 0.6), mh = 60 + r() * 70;
      g.fillRect(mx - 5, y - mh, 10, mh + 1); g.fillRect(mx - 8, y - mh * 0.62, 16, 4); g.fillRect(mx - 7, y - mh, 14, 3);
      g.beginPath(); g.arc(mx, y - mh, 6, Math.PI, 0); g.fill(); g.fillRect(mx - 0.75, y - mh - 14, 1.5, 9);
    } else if (top < 0.5) { // temple spire (shikhara)
      const cx = x + w / 2, sw = Math.min(w * 0.7, 60), sh = 50 + r() * 50;
      g.beginPath(); g.moveTo(cx - sw / 2, y + 1); g.quadraticCurveTo(cx - sw * 0.45, y - sh * 0.7, cx, y - sh);
      g.quadraticCurveTo(cx + sw * 0.45, y - sh * 0.7, cx + sw / 2, y + 1); g.fill();
      g.fillRect(cx - 4, y - sh - 4, 8, 4); g.fillRect(cx - 1, y - sh - 14, 2, 10);
    } else if (top < 0.42) { // mast with a blinking light
      const mx = x + w * (0.3 + r() * 0.4), mh = 26 + r() * 40;
      g.fillRect(mx - 1, y - mh, 2, mh); g.fillRect(mx - 4, y - mh * 0.5, 8, 2);
      c.beacons.push([mx, y - mh, r()]);
    } else if (top < 0.6) { // water tanks
      const n = 1 + ((r() * 3) | 0);
      for (let k = 0; k < n; k++) { const tx = x + 6 + k * 17; if (tx + 12 < x + w) { g.fillRect(tx, y - 11, 12, 11); g.fillRect(tx + 2, y - 13, 8, 2); } }
    }
    // windows
    for (let wy = y + 9; wy < LH - 6; wy += near ? 13 : 11) {
      for (let wx = x + 5; wx < x + w - 6; wx += near ? 10 : 8) {
        if (r() < density) {
          g.fillStyle = wins[(r() * wins.length) | 0];
          g.globalAlpha = 0.25 + r() * 0.5;
          g.fillRect(wx, wy, near ? 4 : 3, near ? 5 : 4);
        }
      }
    }
    g.globalAlpha = 1;
    // a thin lit edge so silhouettes separate
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x, y, 1.5, h);
    x += w + (r() < 0.25 ? 4 + r() * 22 : 0);
  }
  return c;
}

const layerCache = new Map();
function tinted(img, color) { // the layer's silhouette in one flat colour, used as aerial haze
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  return c;
}
function layersFor(li) {
  if (!layerCache.has(li)) {
    const t = THEMES[li];
    layerCache.set(li, [
      { img: makeLayer(li * 31 + 1, t.layers[0], t.win, 170, 360, 0.1, false, t.world, 0), k: 0.07 },
      { img: makeLayer(li * 31 + 5, t.layers[1], t.win, 120, 290, 0.16, false, t.world, 1), k: 0.16 },
      { img: makeLayer(li * 31 + 9, t.layers[2], t.win, 80, 220, 0.2, true, t.world, 2), k: 0.3 },
    ]);
    for (const L of layerCache.get(li)) { L.cool = tinted(L.img, '#b9cbe6'); L.warm = tinted(L.img, '#ffb98f'); }
  }
  return layerCache.get(li);
}

const STARS = Array.from({ length: 140 }, (_, i) => { const r = mulberry(i * 17 + 3); return [r() * 1400, r() * 300, r() * 1.4 + 0.4, r() * TAU]; });
const CLOUDS = Array.from({ length: 6 }, (_, i) => { const r = mulberry(i * 51 + 9); return { x: r() * 1600, y: 40 + r() * 150, s: 0.7 + r() * 0.9, v: 4 + r() * 8 }; });

// ---------------------------------------------------------------- background
export function drawSky(ctx, camX, camY, viewW, li, time, bolt = 0, atm = atmosphere(timeOfDay(li, 0.3))) {
  const t = { ...THEMES[li], sky: atm.sky, horizon: atm.hz, cloud: atm.cloud };
  const g = ctx.createLinearGradient(0, -80, 0, H + 80);
  g.addColorStop(0, t.sky[0]); g.addColorStop(0.55, t.sky[1]); g.addColorStop(1, t.sky[2]);
  ctx.fillStyle = g; ctx.fillRect(0, -120, viewW, H + 240);

  // the sun: low and orange at dusk and dawn, high and white by morning
  if (atm.sun > 0.01) {
    const sx = viewW * 0.3, sy = H * atm.sunY - camY * 0.05, day = Math.max(0, 1 - atm.sunY) ;
    glow(ctx, sx, sy, 260, atm.sunY > 0.6 ? '255,170,100' : '255,240,200', 0.35 * atm.sun);
    glow(ctx, sx, sy, 80, '255,250,225', 0.5 * atm.sun);
    ctx.fillStyle = mixHex('#ff9a55', '#fff6dc', Math.min(1, day * 1.6)); ctx.globalAlpha = atm.sun;
    ctx.beginPath(); ctx.arc(sx, sy, 34, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
  }

  // stars
  ctx.fillStyle = '#fff';
  for (const [sx, sy, sz, ph] of STARS) {
    let x = (sx - camX * 0.01) % 1400; if (x < 0) x += 1400;
    if (x > viewW) continue;
    ctx.globalAlpha = atm.stars * (0.25 + 0.45 * (0.5 + 0.5 * Math.sin(time * 1.7 + ph)));
    if (ctx.globalAlpha < 0.01) continue;
    ctx.fillRect(x, sy - camY * 0.04, sz, sz);
  }
  ctx.globalAlpha = 1;

  // moon
  const mx = viewW * 0.64, my = 74 - camY * 0.05 + (1 - atm.moon) * 30;
  if (atm.moon > 0.01) {
    ctx.globalAlpha = atm.moon;
    glow(ctx, mx, my, 150, hexRgb(t.moon), 0.16);
    ctx.fillStyle = t.moon; ctx.beginPath(); ctx.arc(mx, my, 30, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(120,100,140,0.07)';
    ctx.beginPath(); ctx.arc(mx - 9, my - 6, 7, 0, TAU); ctx.arc(mx + 8, my + 9, 5, 0, TAU); ctx.arc(mx + 11, my - 10, 3.5, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // clouds, lit from the moon side
  for (const c of CLOUDS) {
    let x = (c.x - camX * 0.04 - time * c.v) % 1700; if (x < -300) x += 1700;
    if (x > viewW + 200) continue;
    const y = c.y - camY * 0.05;
    const cg = ctx.createLinearGradient(0, y - 22 * c.s, 0, y + 18 * c.s);
    cg.addColorStop(0, `rgba(${t.cloud},${atm.cloudA})`); cg.addColorStop(1, `rgba(${t.cloud},${atm.cloudA * 0.15})`);
    ctx.fillStyle = cg;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) ctx.ellipse(x + k * 46 * c.s, y + Math.sin(k * 2.1) * 6, 74 * c.s, 15 * c.s, 0, 0, TAU);
    ctx.fill();
  }

  if (atm.rain > 0.2) { // a low storm deck rolling over the city
    for (let k = 0; k < 5; k++) {
      let x = (k * 360 - camX * 0.08 - time * 22) % 1800; if (x < -400) x += 1800;
      ctx.fillStyle = `rgba(${t.cloud},${0.22 * atm.rain})`;
      ctx.beginPath(); ctx.ellipse(x + 180, 40 - camY * 0.05 + (k % 2) * 30, 260, 46, 0, 0, TAU); ctx.fill();
    }
  }

  // lightning flash lights the whole sky
  if (bolt > 0) { ctx.fillStyle = `rgba(235,220,255,${bolt * 0.55})`; ctx.fillRect(0, -120, viewW, H + 240); }

  // searchlights sweeping from the street
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 2; i++) {
    let bx = ((i * 700 + 300) - camX * 0.06) % 1400; if (bx < 0) bx += 1400;
    if (bx > viewW + 300) continue;
    const a = -Math.PI / 2 + Math.sin(time * 0.35 + i * 2.3) * 0.5;
    const len = 620, spread = 0.07;
    const bg = ctx.createLinearGradient(bx, H, bx + Math.cos(a) * len, H + Math.sin(a) * len);
    bg.addColorStop(0, `rgba(${t.horizon},${0.14 * (1 - atm.sun * 0.85)})`); bg.addColorStop(1, `rgba(${t.horizon},0)`);
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.moveTo(bx, H + 40 - camY * 0.3);
    ctx.lineTo(bx + Math.cos(a - spread) * len, H + Math.sin(a - spread) * len);
    ctx.lineTo(bx + Math.cos(a + spread) * len, H + Math.sin(a + spread) * len);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  const world = THEMES[li].world;
  if (world === 'bazaar') drawKites(ctx, camX, camY, viewW, time, atm);
  if (world === 'glass') drawPlane(ctx, camY, viewW, time, atm);

  // skyline layers with haze between them
  const layers = layersFor(li);
  layers.forEach((L, i) => {
    if (world === 'harbour' && i === 1) drawSea(ctx, camX, camY, viewW, time, atm);
    let off = -((camX * L.k) % 1400); if (off > 0) off -= 1400;
    const y = -(LH - H) + 30 - camY * L.k * 1.2;
    for (let x = off; x < viewW; x += 1400) {
      ctx.drawImage(L.img, x, y);
      const fade = 1 - i * 0.3;
      if (atm.cool > 0.01) { ctx.globalAlpha = atm.cool * fade; ctx.drawImage(L.cool, x, y); }
      if (atm.warm > 0.01) { ctx.globalAlpha = atm.warm * fade; ctx.drawImage(L.warm, x, y); }
      ctx.globalAlpha = 1;
      if (bolt > 0.2 || atm.sun > 0.7) continue;
      for (const [bx, by, ph] of L.img.beacons) {
        if (Math.sin(time * 2.4 + ph * 9) > 0.55) { ctx.fillStyle = '#ff3b4f'; ctx.fillRect(x + bx - 1.5, y + by - 1.5, 3, 3); glow(ctx, x + bx, y + by, 9, '255,59,79', 0.35); }
      }
    }
    const hz = ctx.createLinearGradient(0, H * 0.45, 0, H + 40);
    hz.addColorStop(0, `rgba(${t.horizon},0)`); hz.addColorStop(1, `rgba(${t.horizon},${0.13 - i * 0.03})`);
    ctx.fillStyle = hz; ctx.fillRect(0, H * 0.45, viewW, H * 0.6);
  });
}

// ---------------------------------------------------------------- rooftop props (behind the runner, dim)
const PROP_KINDS = ['tank', 'hut', 'dish', 'mast', 'clothes', 'ac', 'lights', 'billboard'];
const WORLD_PROPS = {
  bazaar: ['tank', 'tank', 'hut', 'dish', 'clothes', 'clothes', 'lights', 'lights', 'billboard', 'plants', 'plants'],
  glass: ['hvac', 'hvac', 'antenna', 'helipad', 'led', 'cooling', 'railing'],
  harbour: ['twistlock', 'twistlock', 'lashing', 'lashing', 'hook', 'beacon', 'vent'],
};
const PROP_SPAN = { clothes: 150, lights: 260, billboard: 170, hut: 80, plants: 70, hvac: 70, helipad: 150, led: 170, cooling: 90, railing: 160, drums: 60, hook: 40, rope: 40, buoy: 30, beacon: 20, bollard: 26, antenna: 30, twistlock: 30, lashing: 50, vent: 30 };
function propsFor(b, escapeX) {
  if (b.props) return b.props;
  const out = [];
  const r = mulberry(b.seed * 77 + 5);
  let x = 70 + r() * 80;
  while (x < b.w - 90) {
    const kinds = WORLD_PROPS[b.world] || PROP_KINDS;
    const kind = kinds[(r() * kinds.length) | 0];
    const span = PROP_SPAN[kind] || 50;
    const wx = b.x + x;
    const clash = b.obs.some((o) => wx + span + 50 > o.x && wx - 50 < o.x + o.w) ||
      (b.finale && escapeX != null && wx + span > escapeX - 260);
    if (!clash && x + span < b.w - 40 && !((kind === 'billboard' || kind === 'led') && b.w < 600)) out.push({ kind, x: wx, span, s: r() });
    x += span + 90 + r() * 220;
  }
  b.props = out;
  return out;
}

const SIL = '#0e0a20';
function drawProp(ctx, p, x, top, t, time) {
  const rim = t.rim;
  ctx.lineCap = 'round';
  switch (p.kind) {
    case 'tank': { // black plastic water tank on a steel stand
      ctx.fillStyle = '#17142a'; ctx.fillRect(x + 4, top - 14, 3, 14); ctx.fillRect(x + 29, top - 14, 3, 14); ctx.fillRect(x + 2, top - 16, 32, 3);
      ctx.fillStyle = SIL; rr(ctx, x, top - 48, 36, 34, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1;
      for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x + 2, top - 48 + k * 8.5); ctx.lineTo(x + 34, top - 48 + k * 8.5); ctx.stroke(); }
      ctx.fillStyle = SIL; ctx.beginPath(); ctx.ellipse(x + 18, top - 49, 9, 3.5, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = rim; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x + 1, top - 20); ctx.lineTo(x + 1, top - 42); ctx.quadraticCurveTo(x + 1, top - 48, x + 8, top - 48); ctx.lineTo(x + 18, top - 48); ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case 'hut': { // stair access room with a lit door
      ctx.fillStyle = SIL; ctx.fillRect(x, top - 58, 74, 58); ctx.fillRect(x - 5, top - 63, 84, 6);
      const warm = hexRgb(t.win[0]);
      ctx.fillStyle = `rgba(${warm},0.85)`; ctx.fillRect(x + 44, top - 38, 16, 38);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x + 44, top - 38, 4, 38);
      glow(ctx, x + 52, top - 46, 30, warm, 0.35);
      ctx.fillStyle = t.win[0]; ctx.beginPath(); ctx.arc(x + 52, top - 45, 2.5, 0, TAU); ctx.fill();
      ctx.fillStyle = `rgba(${warm},0.12)`; ctx.beginPath(); ctx.ellipse(x + 56, top + 1, 46, 4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = rim; ctx.globalAlpha = 0.4; ctx.fillRect(x - 5, top - 63, 84, 1.5); ctx.fillRect(x, top - 57, 1.5, 57); ctx.globalAlpha = 1;
      break;
    }
    case 'dish': {
      ctx.strokeStyle = SIL; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + 14, top); ctx.lineTo(x + 14, top - 22); ctx.stroke();
      ctx.fillStyle = SIL; ctx.save(); ctx.translate(x + 14, top - 30); ctx.rotate(-0.6);
      ctx.beginPath(); ctx.ellipse(0, 0, 15, 6, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = rim; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(0, 0, 15, 6, 0, Math.PI, TAU); ctx.stroke();
      ctx.restore(); ctx.globalAlpha = 1;
      break;
    }
    case 'mast': {
      const mh = 96;
      ctx.strokeStyle = SIL; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + 9, top - mh); ctx.lineTo(x + 18, top); ctx.stroke();
      ctx.lineWidth = 1;
      ctx.beginPath(); for (let k = 0; k < 6; k++) { const y0 = top - k * 15, y1 = top - (k + 1) * 15; const w0 = 9 * (1 - k / 6.4), w1 = 9 * (1 - (k + 1) / 6.4); ctx.moveTo(x + 9 - w0, y0); ctx.lineTo(x + 9 + w1, y1); } ctx.stroke();
      if (Math.sin(time * 3 + p.s * 10) > 0.2) { ctx.fillStyle = '#ff3b4f'; ctx.beginPath(); ctx.arc(x + 9, top - mh - 2, 2.5, 0, TAU); ctx.fill(); glow(ctx, x + 9, top - mh - 2, 16, '255,59,79', 0.5); }
      break;
    }
    case 'clothes': { // washing line, clothes swaying in the wind
      ctx.strokeStyle = SIL; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top - 54); ctx.moveTo(x + 150, top); ctx.lineTo(x + 150, top - 54); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, top - 50); ctx.quadraticCurveTo(x + 75, top - 38, x + 150, top - 50); ctx.stroke();
      const cols = ['#c2475f', '#c99a3a', '#3f8fa3', '#7b55b3', '#4f9a6a'];
      for (let k = 0; k < 5; k++) {
        const u = (k + 0.6) / 5.6, cx = x + 150 * u, cy = top - 50 + 4 * 12 * u * (1 - u);
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.sin(time * 2.2 + k + p.s * 6) * 0.12);
        ctx.fillStyle = cols[(k + ((p.s * 5) | 0)) % 5]; ctx.globalAlpha = 0.55;
        ctx.fillRect(-8, 0, 16, 18 + (k % 2) * 8);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'ac': {
      for (let k = 0; k < 2; k++) {
        const ax = x + k * 30;
        ctx.fillStyle = SIL; ctx.fillRect(ax, top - 22, 26, 22);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(ax + 13, top - 11, 7, 0, TAU); ctx.stroke();
        const a = time * 9 + k;
        ctx.beginPath(); ctx.moveTo(ax + 13 - Math.cos(a) * 6, top - 11 - Math.sin(a) * 6); ctx.lineTo(ax + 13 + Math.cos(a) * 6, top - 11 + Math.sin(a) * 6); ctx.stroke();
        ctx.fillStyle = rim; ctx.globalAlpha = 0.4; ctx.fillRect(ax, top - 22, 26, 1.2); ctx.globalAlpha = 1;
      }
      break;
    }
    case 'lights': { // festival string lights between two poles
      ctx.strokeStyle = SIL; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top - 78); ctx.moveTo(x + 260, top); ctx.lineTo(x + 260, top - 66); ctx.stroke();
      const cols = ['255,90,120', '255,200,90', '120,230,255', '150,255,170', '220,140,255'];
      const pt = (u) => [x + 260 * u, top - 76 + 12 * u + 4 * 26 * u * (1 - u)];
      ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); for (let k = 0; k <= 20; k++) { const [px, py] = pt(k / 20); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.stroke();
      for (let k = 1; k < 20; k++) {
        const [px, py] = pt(k / 20), c = cols[k % 5];
        const on = 0.55 + 0.45 * Math.sin(time * 3 + k * 1.3);
        ctx.fillStyle = `rgba(${c},${0.18 * on})`; ctx.beginPath(); ctx.arc(px, py + 3, 6, 0, TAU); ctx.fill();
        ctx.fillStyle = `rgba(${c},${0.6 + 0.4 * on})`; ctx.beginPath(); ctx.arc(px, py + 3, 2, 0, TAU); ctx.fill();
      }
      break;
    }
    default: drawWorldProp(ctx, p, x, top, t, time); break;
    case 'billboard': {
      const words = ['CHAI 10', 'FLY HIGH', 'GOLD LOANS', 'NEW SAMOSA', 'RUN CITY'];
      ctx.fillStyle = SIL; ctx.fillRect(x + 30, top - 70, 5, 70); ctx.fillRect(x + 130, top - 70, 5, 70);
      ctx.fillRect(x, top - 72, 165, 4);
      ctx.fillStyle = '#151030'; ctx.fillRect(x, top - 142, 165, 70);
      const pg = ctx.createLinearGradient(0, top - 142, 0, top - 72);
      pg.addColorStop(0, `rgba(${hexRgb(t.win[1])},0.22)`); pg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pg; ctx.fillRect(x + 3, top - 139, 159, 64);
      ctx.fillStyle = `rgba(${hexRgb(t.win[0])},0.55)`; ctx.font = '900 26px "Big Shoulders Stencil Display", Impact, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(words[(p.s * words.length) | 0], x + 82, top - 98);
      for (let k = 0; k < 3; k++) glow(ctx, x + 30 + k * 52, top - 74, 26, hexRgb(t.win[0]), 0.18);
      break;
    }
  }
}

// ---------------------------------------------------------------- buildings
export function drawGaps(ctx, buildings, camX, viewW, li) {
  const t = THEMES[li];
  for (let i = 0; i < buildings.length - 1; i++) {
    const a = buildings[i], b = buildings[i + 1];
    const x0 = a.x + a.w - camX, x1 = b.x - camX;
    if (x1 - x0 < 2 || x1 < 0 || x0 > viewW) continue;
    const top = Math.min(a.top, b.top);
    const g = ctx.createLinearGradient(0, top, 0, H + 120);
    g.addColorStop(0, 'rgba(5,3,14,0)'); g.addColorStop(0.35, 'rgba(5,3,14,0.55)'); g.addColorStop(1, `rgba(${t.horizon},0.35)`);
    ctx.fillStyle = g; ctx.fillRect(x0, top, x1 - x0, H + 120 - top);
    if (t.world === 'glass') { drawTrafficBelow(ctx, x0, x1, camX); continue; }
    if (t.world === 'harbour') { drawWaterBelow(ctx, x0, x1, camX); continue; }
    // sagging cables across the alley
    ctx.strokeStyle = 'rgba(8,5,18,0.9)'; ctx.lineWidth = 1.5;
    for (let k = 0; k < 2; k++) {
      const ya = a.top + 30 + k * 22, yb = b.top + 24 + k * 26;
      ctx.beginPath(); ctx.moveTo(x0, ya); ctx.quadraticCurveTo((x0 + x1) / 2, Math.max(ya, yb) + 26, x1, yb); ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- 3D depth
// The city is still played side-on, but each building is drawn as a solid block in one-point
// perspective: the roof surface stretches back toward a vanishing point in the middle of the screen,
// and the side wall facing that point is visible. As the camera moves, the side walls swing round,
// which gives real depth. vp = { x, y, k }: vanishing point and how deep a block goes (0..1).
const toBack = (vp, x, y, k = vp.k) => [x + (vp.x - x) * k, y + (vp.y - y) * k];
function quad(ctx, a, b, c, d) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.closePath(); ctx.fill(); }

// Draw this pass for every building BEFORE the fronts, so nearer facades always cover side walls.
export function drawBuildingDepth(ctx, b, camX, viewW, li, vp) {
  const sx = b.x - camX;
  if (sx > viewW + 80 || sx + b.w < -80) return;
  const t = THEMES[li];
  const bottom = H + 130, base = t.facade[(rnd(b.seed, 1) * t.facade.length) | 0];
  const L = sx, R = sx + b.w;
  // side wall facing the vanishing point
  const side = R < vp.x ? R : L > vp.x ? L : null;
  if (side != null) {
    const a = [side, b.top], d = [side, bottom], ab = toBack(vp, side, b.top), db = toBack(vp, side, bottom);
    ctx.fillStyle = base; quad(ctx, a, ab, db, d);
    const g = ctx.createLinearGradient(side, 0, ab[0], 0);
    g.addColorStop(0, 'rgba(2,1,8,0.62)'); g.addColorStop(1, 'rgba(2,1,8,0.35)');
    ctx.fillStyle = g; quad(ctx, a, ab, db, d);
    // a few lit windows on the side wall, squeezed by perspective
    for (let row = 0, wy = b.top + 34; wy < bottom - 20; wy += 42, row++) {
      if (rnd(b.seed, row, 77) > 0.35) continue;
      const u0 = 0.25, u1 = 0.6, p0 = toBack(vp, side, wy, vp.k * u0), p1 = toBack(vp, side, wy, vp.k * u1);
      const p2 = toBack(vp, side, wy + 20, vp.k * u1), p3 = toBack(vp, side, wy + 20, vp.k * u0);
      ctx.fillStyle = t.win[row % t.win.length]; ctx.globalAlpha = 0.4; quad(ctx, p0, p1, p2, p3); ctx.globalAlpha = 1;
    }
  }
  // roof surface: the flat top of the block, lit from above
  const fl = [L - 3, b.top - 7], fr = [R + 3, b.top - 7], br = toBack(vp, R + 3, b.top - 7), bl = toBack(vp, L - 3, b.top - 7);
  const rg = ctx.createLinearGradient(0, bl[1], 0, fl[1]);
  const roofBase = t.world === 'glass' ? '#1d3450' : t.world === 'harbour' ? mixHex(base, '#3a3f4a', 0.45) : mixHex(base, '#c9a27a', 0.35);
  rg.addColorStop(0, mixHex(roofBase, t.rim, 0.12)); rg.addColorStop(1, mixHex(roofBase, t.rim, 0.32));
  ctx.fillStyle = rg; quad(ctx, fl, fr, br, bl);
  // tar seams running back, and the far parapet catching the light
  ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 1;
  for (let x = L + 120; x < R - 40; x += t.world === 'harbour' ? 12 : t.world === 'glass' ? 60 : 160) { const p = toBack(vp, x, b.top - 7); ctx.beginPath(); ctx.moveTo(x, b.top - 7); ctx.lineTo(p[0], p[1]); ctx.stroke(); }
  ctx.strokeStyle = t.rim; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(bl[0], bl[1]); ctx.lineTo(br[0], br[1]); ctx.stroke(); ctx.globalAlpha = 1;
}

export function drawBuilding(ctx, b, camX, viewW, li, time, escapeX) {
  const sx = b.x - camX;
  if (sx > viewW + 20 || sx + b.w < -20) return;
  const t = THEMES[li];
  const bottom = H + 130;
  const base = t.facade[(rnd(b.seed, 1) * t.facade.length) | 0];
  const style = rnd(b.seed, 2);
  b.world = t.world;

  // props stand on the roof, behind everything else
  for (const p of propsFor(b, escapeX)) {
    const px = p.x - camX;
    if (px > viewW + 30 || px + p.span < -30) continue;
    drawProp(ctx, p, px, b.top - 6, t, time);
  }

  ctx.fillStyle = base; ctx.fillRect(sx, b.top, b.w, bottom - b.top);

  // windows (only the visible part)
  const vx0 = Math.max(sx, -40), vx1 = Math.min(sx + b.w, viewW + 40);
  if (t.world === 'glass') drawGlassFront(ctx, b, sx, bottom, vx0, vx1, t, time, camX);
  else if (t.world === 'harbour') drawContainerFront(ctx, b, sx, bottom, vx0, vx1, t, time);
  else if (style < 0.42) { // apartment grid with AC boxes and the odd silhouette
    for (let wy = b.top + 30, row = 0; wy < bottom; wy += 42, row++) {
      for (let wx = sx + 22, col = 0; wx < sx + b.w - 34; wx += 40, col++) {
        if (wx < vx0 - 30 || wx > vx1) continue;
        const v = rnd(b.seed, row, col);
        if (v < 0.3) {
          const c = t.win[(v * 10 | 0) % t.win.length];
          ctx.fillStyle = `rgba(${hexRgb(c)},0.12)`; ctx.fillRect(wx - 4, wy - 4, 26, 30);
          ctx.fillStyle = c; ctx.globalAlpha = 0.8; archPath(ctx, wx, wy, 18, 22); ctx.fill(); ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(20,60,50,0.75)'; ctx.fillRect(wx - 6, wy + 4, 5, 18); ctx.fillRect(wx + 19, wy + 4, 5, 18); // shutters
          ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(wx + 8, wy, 2, 22);
          if (v < 0.03) { ctx.fillStyle = 'rgba(10,6,24,0.85)'; ctx.beginPath(); ctx.arc(wx + 12, wy + 11, 3.5, 0, TAU); ctx.fill(); ctx.fillRect(wx + 6, wy + 15, 12, 7); }
        } else if (v < 0.34) { // TV glow
          ctx.fillStyle = t.tv; ctx.globalAlpha = 0.35 + 0.3 * Math.sin(time * 13 + col * 3 + row) * Math.sin(time * 5.3 + row);
          ctx.fillRect(wx, wy, 18, 22); ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = 'rgba(0,0,0,0.32)'; archPath(ctx, wx, wy, 18, 22); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(wx + 2, wy + 6, 3, 14);
        }
        if (rnd(b.seed, row + 50, col) < 0.16) { ctx.fillStyle = 'rgba(8,5,18,0.75)'; ctx.fillRect(wx + 2, wy + 25, 15, 8); ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(wx + 3, wy + 27, 13, 1); }
      }
    }
  } else if (style < 0.72) { // office: ribbon windows
    for (let wy = b.top + 28, row = 0; wy < bottom; wy += 40, row++) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(Math.max(sx + 16, vx0), wy, Math.min(sx + b.w - 16, vx1) - Math.max(sx + 16, vx0), 16);
      for (let wx = sx + 16, col = 0; wx < sx + b.w - 24; wx += 24, col++) {
        if (wx < vx0 - 24 || wx > vx1) continue;
        const v = rnd(b.seed, row, col >> 2);
        if (v < 0.35) { ctx.fillStyle = t.win[(row + (col >> 2)) % t.win.length]; ctx.globalAlpha = 0.65; ctx.fillRect(wx, wy, 22, 16); ctx.globalAlpha = 1; }
        ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(wx + 22, wy, 2, 16);
      }
    }
  } else { // balconies with railings
    for (let wy = b.top + 34, row = 0; wy < bottom; wy += 48, row++) {
      for (let wx = sx + 24, col = 0; wx < sx + b.w - 60; wx += 64, col++) {
        if (wx < vx0 - 60 || wx > vx1) continue;
        const v = rnd(b.seed, row, col);
        ctx.fillStyle = v < 0.32 ? t.win[col % t.win.length] : 'rgba(0,0,0,0.32)';
        ctx.globalAlpha = v < 0.32 ? 0.7 : 1; ctx.fillRect(wx + 6, wy, 30, 26); ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(8,5,18,0.8)'; ctx.fillRect(wx, wy + 26, 44, 3);
        ctx.fillStyle = 'rgba(8,5,18,0.55)';
        for (let k = 0; k < 44; k += 5) ctx.fillRect(wx + k, wy + 17, 1.3, 9);
        ctx.fillRect(wx, wy + 16, 44, 1.5);
      }
    }
  }

  if (t.world === 'bazaar') { // painted plaster: a lighter cornice band per floor and the odd hand-painted ad
    ctx.fillStyle = 'rgba(255,225,190,0.07)';
    for (let wy = b.top + 18; wy < Math.min(bottom, H + 40); wy += 42) ctx.fillRect(Math.max(sx, vx0), wy, Math.min(sx + b.w, vx1) - Math.max(sx, vx0), 3);
    if (rnd(b.seed, 9) < 0.5 && b.w > 260) {
      const ads = ['CHAI 10', 'SILK HOUSE', 'SWEETS', 'TAILOR', 'SPICES'], ax = sx + 30 + rnd(b.seed, 10) * (b.w - 230);
      if (ax > vx0 - 200 && ax < vx1) {
        ctx.fillStyle = 'rgba(255,214,140,0.16)'; ctx.fillRect(ax, b.top + 96, 170, 34);
        ctx.fillStyle = 'rgba(255,230,180,0.42)'; ctx.font = '900 22px "Big Shoulders Stencil Display", Impact, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(ads[(rnd(b.seed, 11) * ads.length) | 0], ax + 85, b.top + 121);
      }
    }
  }
  // shading: darker toward the street, a few rain stains
  const sh = ctx.createLinearGradient(0, b.top, 0, H + 60);
  sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(3,2,10,0.62)');
  ctx.fillStyle = sh; ctx.fillRect(sx, b.top, b.w, bottom - b.top);
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let k = 0; k < 3; k++) { const kx = sx + rnd(b.seed, 7, k) * (b.w - 20); if (kx > vx0 - 10 && kx < vx1) ctx.fillRect(kx, b.top + 8, 6 + k * 3, 60 + k * 40); }
  // edges: moonlit left side, shadowed right side
  ctx.fillStyle = t.rim; ctx.globalAlpha = 0.28; ctx.fillRect(sx, b.top, 2, bottom - b.top); ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(sx + b.w - 7, b.top, 7, bottom - b.top);
  // parapet: the line you run on glows a little so it always reads
  const cap = t.world === 'glass' ? '#2a4a6e' : t.world === 'harbour' ? '#4a4f5c' : '#7a4a3a';
  ctx.fillStyle = cap; ctx.fillRect(sx - 3, b.top - 7, b.w + 6, 9);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(sx, b.top + 2, b.w, 7);
  if (t.world === 'bazaar') { // little jaali cut-outs along the parapet
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let k = sx + 8; k < sx + b.w - 8; k += 16) if (k > vx0 - 16 && k < vx1) ctx.fillRect(k, b.top - 4, 6, 3);
  } else if (t.world === 'glass') { // brushed-steel cap with a cool light line
    ctx.fillStyle = 'rgba(170,220,255,0.18)'; ctx.fillRect(sx - 3, b.top - 3, b.w + 6, 1);
  } else { // container top rail with corner castings
    ctx.fillStyle = '#2a2d36';
    for (let k = sx; k < sx + b.w; k += 120) if (k > vx0 - 120 && k < vx1) ctx.fillRect(k, b.top - 7, 8, 9);
  }
  ctx.fillStyle = t.rim; ctx.globalAlpha = 0.85; ctx.fillRect(sx - 3, b.top - 7, b.w + 6, 1.6); ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- obstacles
// Is this hurdle solid right now? Smashed boxes are gone. In the glass towers the hanging hurdle is a
// window-cleaning cradle that winches up out of the way for a moment every few seconds.
const CRADLE_CYCLE = 3.0, CRADLE_UP = 1.1, CRADLE_MOVE = 0.3;
export function cradleLift(o, time) { // 0 = lowered across your path, 1 = winched up clear
  const ph = (time + o.id * 0.53) % CRADLE_CYCLE, down = CRADLE_CYCLE - CRADLE_UP - 2 * CRADLE_MOVE;
  if (ph < down) return 0;
  if (ph < down + CRADLE_MOVE) return (ph - down) / CRADLE_MOVE;
  if (ph < down + CRADLE_MOVE + CRADLE_UP) return 1;
  return 1 - (ph - down - CRADLE_MOVE - CRADLE_UP) / CRADLE_MOVE;
}
export function obstacleActive(o, li, time) {
  if (o.broken) return false;
  if (o.type === 'sign' && worldOf(li) === 'glass') return cradleLift(o, time) < 0.7;
  return true;
}
// What a smashed hurdle breaks into: colours, piece size, a puff of powder, and the sound material.
export function smashLook(li) {
  const w = worldOf(li);
  if (w === 'bazaar') return { cols: ['#b8875a', '#9a6e45', '#d9b48a', '#f2ede4'], size: 9, mat: 'card', label: 'Boxes busted!' };
  if (w === 'glass') return { cols: ['#c49a6c', '#a77d52', '#e8e4dc', '#d9eef7'], size: 9, mat: 'card', label: 'Smash!' };
  return { cols: ['#c4843f', '#7a4a22', '#e0a866'], size: 10, mat: 'wood', label: 'Crate smashed!' };
}

export function drawObstacle(ctx, o, camX, b, li, time, vp = null) {
  const t = THEMES[li];
  const x = o.x - camX, w = o.w;
  if (o.broken) return;
  const world = t.world;
  if (world === 'bazaar' && drawBazaarObstacle(ctx, o, x, w, b, time)) return;
  if (world === 'glass' && drawGlassObstacle(ctx, o, x, w, b, time)) return;
  if (world === 'harbour' && o.type !== 'crate' && drawHarbourObstacle(ctx, o, x, w, b, time)) return;
  if (o.type === 'crate') {
    const y = o.y1, h = o.y2 - o.y1;
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x + w / 2 + 6, o.y2, w * 0.7, 4, 0, 0, TAU); ctx.fill();
    if (vp) { // the crate is a real box: lit lid and the side facing the vanishing point
      const k = 0.035, side = x + w < vp.x ? x + w : x > vp.x ? x : null;
      if (side != null) { ctx.fillStyle = '#5a3417'; quad(ctx, [side, y], toBack(vp, side, y, k), toBack(vp, side, y + h, k), [side, y + h]); }
      ctx.fillStyle = '#e0a866'; quad(ctx, [x, y], [x + w, y], toBack(vp, x + w, y, k), toBack(vp, x, y, k));
      ctx.strokeStyle = '#7a4a22'; ctx.lineWidth = 1; ctx.beginPath(); const m0 = toBack(vp, x + w / 2, y, k); ctx.moveTo(x + w / 2, y); ctx.lineTo(m0[0], m0[1]); ctx.stroke();
    }
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#c4843f'); g.addColorStop(1, '#7a4a22');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(60,32,12,0.55)';
    for (let k = 1; k < 3; k++) ctx.fillRect(x, y + (h / 3) * k - 1, w, 2);
    ctx.fillStyle = '#5e3818'; ctx.fillRect(x, y, 5, h); ctx.fillRect(x + w - 5, y, 5, h); ctx.fillRect(x, y, w, 4); ctx.fillRect(x, y + h - 4, w, 4);
    ctx.strokeStyle = '#5e3818'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x + 5, y + h - 5); ctx.lineTo(x + w - 5, y + 5); ctx.stroke();
    ctx.fillStyle = '#c9c3d9'; for (const [cx, cy] of [[x, y], [x + w - 5, y], [x, y + h - 5], [x + w - 5, y + h - 5]]) ctx.fillRect(cx, cy, 5, 5);
    ctx.fillStyle = '#ffe1b0'; ctx.globalAlpha = 0.8; ctx.fillRect(x, y, w, 1.5); ctx.fillRect(x, y, 1.5, h); ctx.globalAlpha = 1;
    if (world === 'harbour') { // cargo crate: stencil and a strap
      ctx.fillStyle = 'rgba(30,20,10,0.55)'; ctx.font = '900 9px "Big Shoulders Stencil Display", Impact, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('FRAGILE', x + w / 2, y + h / 2 + 3);
      ctx.fillStyle = '#2f6fa8'; ctx.fillRect(x + w * 0.3, y, 4, h);
    }
  } else if (o.type === 'barrier') {
    const y = o.y1, h = o.y2 - o.y1;
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x + w / 2 + 6, o.y2, w, 4, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#5b6276'; ctx.fillRect(x + 2, y + 6, 5, h - 6); ctx.fillRect(x + w - 7, y + 6, 5, h - 6);
    ctx.fillRect(x - 4, o.y2 - 4, 14, 4); ctx.fillRect(x + w - 10, o.y2 - 4, 14, 4);
    for (const by of [y + 8, y + h * 0.5]) {
      ctx.save(); ctx.beginPath(); ctx.rect(x - 6, by, w + 12, 15); ctx.clip();
      ctx.fillStyle = '#f2eef8'; ctx.fillRect(x - 6, by, w + 12, 15);
      ctx.fillStyle = '#e8344e'; for (let k = -20; k < w + 20; k += 14) { ctx.beginPath(); ctx.moveTo(x + k, by + 15); ctx.lineTo(x + k + 7, by + 15); ctx.lineTo(x + k + 22, by); ctx.lineTo(x + k + 15, by); ctx.closePath(); ctx.fill(); }
      ctx.restore();
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x - 6, by + 12, w + 12, 3);
    }
    const on = Math.sin(time * 7 + o.id) > 0;
    ctx.fillStyle = on ? '#ffc23a' : '#7a5a1a'; ctx.beginPath(); ctx.arc(x + w / 2, y + 1, 5, 0, TAU); ctx.fill();
    if (on) glow(ctx, x + w / 2, y + 1, 34, '255,194,58', 0.45);
  } else if (o.type === 'sign') {
    const cols = ['255,79,216', '77,255,181', '255,210,63'];
    const c = cols[o.id % 3], h = o.y2 - o.y1;
    const flick = Math.sin(time * 31 + o.id * 7) > 0.96 ? 0.35 : 1;
    // gantry
    ctx.fillStyle = '#251d44'; ctx.fillRect(x + 8, o.y1 - 420, 4, 420); ctx.fillRect(x + w - 12, o.y1 - 420, 4, 420);
    ctx.fillRect(x - 4, o.y1 - 6, w + 8, 5);
    // light spill on the roof and the clear gap underneath
    const sp = ctx.createLinearGradient(0, o.y2, 0, b.top);
    sp.addColorStop(0, `rgba(${c},${0.16 * flick})`); sp.addColorStop(1, `rgba(${c},0.03)`);
    ctx.fillStyle = sp; ctx.beginPath(); ctx.moveTo(x + 4, o.y2); ctx.lineTo(x + w - 4, o.y2); ctx.lineTo(x + w + 24, b.top); ctx.lineTo(x - 24, b.top); ctx.closePath(); ctx.fill();
    ctx.fillStyle = `rgba(${c},${0.28 * flick})`; ctx.beginPath(); ctx.ellipse(x + w / 2, b.top - 1, w * 0.75, 5, 0, 0, TAU); ctx.fill();
    glow(ctx, x + w / 2, o.y1 + h / 2, h * 0.75, c, 0.22 * flick);
    ctx.fillStyle = '#120a26'; rr(ctx, x, o.y1, w, h, 8); ctx.fill();
    ctx.strokeStyle = `rgba(${c},${0.9 * flick})`; ctx.lineWidth = 3; ctx.shadowColor = `rgb(${c})`; ctx.shadowBlur = 16 * flick;
    rr(ctx, x + 5, o.y1 + 5, w - 10, h - 10, 6); ctx.stroke();
    const word = (THEMES[li].world === 'glass' ? ['BANK', 'BAR', 'OPEN', 'TOWER'] : THEMES[li].world === 'harbour' ? ['DOCK', 'PIER', 'BAR', 'SHIP'] : ['CHAI', 'SALE', 'OPEN', 'HOTEL'])[o.id % 4];
    ctx.font = '900 24px "Big Shoulders Stencil Display", Impact, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(${c},${flick})`;
    const step = Math.min(30, (h - 30) / word.length);
    [...word].forEach((ch, i) => ctx.fillText(ch, x + w / 2, o.y1 + 34 + i * step));
    ctx.shadowBlur = 0;
    ctx.fillStyle = `rgba(255,255,255,${0.75 * flick})`;
    [...word].forEach((ch, i) => { ctx.font = '900 22px "Big Shoulders Stencil Display", Impact, sans-serif'; ctx.fillText(ch, x + w / 2, o.y1 + 33 + i * step); });
  }
}

export function drawLoot(ctx, it, camX, time) {
  const x = it.x - camX, y = it.y + Math.sin(time * 4 + it.id) * 3;
  glow(ctx, x, y, 30, '255,205,80', 0.28 + 0.1 * Math.sin(time * 5 + it.id));
  ctx.fillStyle = '#d99b25';
  ctx.beginPath(); ctx.moveTo(x - 6, y - 10); ctx.lineTo(x + 6, y - 10); ctx.lineTo(x + 9, y - 15); ctx.lineTo(x - 9, y - 15); ctx.closePath(); ctx.fill();
  const g = ctx.createRadialGradient(x - 4, y - 2, 2, x, y + 2, 14);
  g.addColorStop(0, '#ffe08a'); g.addColorStop(1, '#d4921c');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y + 2, 12, 11.5, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#9a6410'; ctx.fillRect(x - 7, y - 10, 14, 3);
  ctx.fillStyle = '#6b4300'; ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('₹', x, y + 7);
  // a glint that sweeps across
  const s = (time * 1.3 + it.id * 0.37) % 2.2;
  if (s < 0.5) {
    const k = Math.sin((s / 0.5) * Math.PI);
    ctx.fillStyle = `rgba(255,255,255,${k})`;
    ctx.save(); ctx.translate(x + 8, y - 6); ctx.rotate(time * 2);
    ctx.beginPath(); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; ctx.lineTo(Math.cos(a) * 6 * k, Math.sin(a) * 6 * k); ctx.lineTo(Math.cos(a + 0.785) * 1.5, Math.sin(a + 0.785) * 1.5); } ctx.fill();
    ctx.restore();
  }
}

// ---------------------------------------------------------------- helicopter
// lift: how far it has climbed (finale). Returns where the ladder ends, for the runner to grab.
export function drawHelicopter(ctx, b, camX, escapeX, time, lift = 0) {
  const hx = escapeX - camX + 70, hy = b.top - 175 + Math.sin(time * 3) * 4 - lift;
  // landing lights along the roof edge + painted pad
  ctx.strokeStyle = 'rgba(255,210,110,0.7)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(escapeX - camX + 70, b.top - 1, 120, 6, 0, 0, TAU); ctx.stroke();
  for (let k = 0; k < 7; k++) {
    const lx = escapeX - camX - 50 + k * 40, on = Math.floor(time * 6 - k) % 7 === 0;
    ctx.fillStyle = on ? '#ffe39a' : '#7a6a3a'; ctx.fillRect(lx - 2, b.top - 4, 4, 3);
    if (on) glow(ctx, lx, b.top - 3, 18, '255,220,140', 0.5);
  }
  // searchlight pool
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const lg = ctx.createLinearGradient(0, hy + 30, 0, b.top);
  lg.addColorStop(0, 'rgba(255,245,210,0.2)'); lg.addColorStop(1, 'rgba(255,245,210,0.04)');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.moveTo(hx - 30, hy + 28); ctx.lineTo(hx - 18, hy + 28); ctx.lineTo(hx + 20, b.top); ctx.lineTo(hx - 130, b.top); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,245,210,0.12)'; ctx.beginPath(); ctx.ellipse(hx - 55, b.top, 80, 7, 0, 0, TAU); ctx.fill();
  ctx.restore();
  // rope ladder from the open door
  const lx = hx + 8, ly0 = hy + 26, ly1 = Math.min(b.top - 10, ly0 + 139), sway = Math.sin(time * 2) * 6;
  ctx.strokeStyle = '#e0b860'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(lx - 7, ly0); ctx.quadraticCurveTo(lx - 7 + sway * 0.5, (ly0 + ly1) / 2, lx - 7 + sway, ly1); ctx.moveTo(lx + 7, ly0); ctx.quadraticCurveTo(lx + 7 + sway * 0.5, (ly0 + ly1) / 2, lx + 7 + sway, ly1); ctx.stroke();
  ctx.lineWidth = 1.5;
  for (let y = ly0 + 12; y < ly1; y += 13) { const u = (y - ly0) / (ly1 - ly0), s = sway * u; ctx.beginPath(); ctx.moveTo(lx - 7 + s, y); ctx.lineTo(lx + 7 + s, y); ctx.stroke(); }
  // tail boom, fin, tail rotor
  ctx.fillStyle = '#26304a';
  ctx.beginPath(); ctx.moveTo(hx + 40, hy - 14); ctx.lineTo(hx + 175, hy - 8); ctx.lineTo(hx + 175, hy); ctx.lineTo(hx + 40, hy + 10); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(hx + 160, hy - 6); ctx.lineTo(hx + 182, hy - 40); ctx.lineTo(hx + 190, hy - 40); ctx.lineTo(hx + 178, hy); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(220,230,255,0.55)'; ctx.lineWidth = 3;
  const tr = Math.sin(time * 50) * 16; ctx.beginPath(); ctx.moveTo(hx + 186, hy - 20 - tr); ctx.lineTo(hx + 186, hy - 20 + tr); ctx.stroke();
  // body
  const bg = ctx.createLinearGradient(0, hy - 32, 0, hy + 32);
  bg.addColorStop(0, '#46557a'); bg.addColorStop(0.5, '#2c3854'); bg.addColorStop(1, '#161d30');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.moveTo(hx - 78, hy + 6); ctx.quadraticCurveTo(hx - 80, hy - 26, hx - 30, hy - 30); ctx.lineTo(hx + 40, hy - 26);
  ctx.quadraticCurveTo(hx + 62, hy - 10, hx + 50, hy + 20); ctx.lineTo(hx - 50, hy + 28); ctx.quadraticCurveTo(hx - 76, hy + 24, hx - 78, hy + 6); ctx.fill();
  ctx.fillStyle = '#ffb547'; ctx.fillRect(hx - 60, hy + 6, 108, 5);
  // cockpit glass
  const cg = ctx.createLinearGradient(hx - 74, hy - 24, hx - 30, hy + 8);
  cg.addColorStop(0, '#c8f4ff'); cg.addColorStop(1, '#3f86b0');
  ctx.fillStyle = cg; ctx.beginPath(); ctx.moveTo(hx - 74, hy + 2); ctx.quadraticCurveTo(hx - 74, hy - 22, hx - 36, hy - 25); ctx.lineTo(hx - 30, hy + 2); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(hx - 62, hy - 16, 14, 3);
  // open door, warm inside
  ctx.fillStyle = '#ffcf7a'; ctx.fillRect(hx - 6, hy - 18, 30, 34);
  ctx.fillStyle = 'rgba(120,60,0,0.35)'; ctx.fillRect(hx - 6, hy - 18, 30, 8);
  // skids
  ctx.strokeStyle = '#1a2133'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(hx - 50, hy + 26); ctx.lineTo(hx - 46, hy + 40); ctx.moveTo(hx + 30, hy + 22); ctx.lineTo(hx + 26, hy + 40);
  ctx.moveTo(hx - 70, hy + 40); ctx.lineTo(hx + 48, hy + 40); ctx.quadraticCurveTo(hx + 56, hy + 40, hx + 58, hy + 34); ctx.stroke();
  // rotor: mast, blur disc, two blades
  ctx.fillStyle = '#1a2133'; ctx.fillRect(hx - 3, hy - 42, 6, 13);
  ctx.fillStyle = 'rgba(210,225,255,0.12)'; ctx.beginPath(); ctx.ellipse(hx, hy - 42, 165, 6, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(225,235,255,0.75)'; ctx.lineWidth = 3;
  for (let k = 0; k < 2; k++) { const s = Math.cos(time * 38 + k * Math.PI / 2) * 160; ctx.beginPath(); ctx.moveTo(hx - s, hy - 42); ctx.lineTo(hx + s, hy - 42); ctx.stroke(); }
  // nav lights
  if (Math.sin(time * 5) > 0) { ctx.fillStyle = '#ff3b4f'; ctx.beginPath(); ctx.arc(hx + 188, hy - 40, 3, 0, TAU); ctx.fill(); glow(ctx, hx + 188, hy - 40, 18, '255,59,79', 0.5); }
  ctx.fillStyle = '#5dff9a'; ctx.beginPath(); ctx.arc(hx - 70, hy + 16, 2.5, 0, TAU); ctx.fill();
  return { x: lx + sway, y: ly1 };
}

// ---------------------------------------------------------------- weather and foreground
const MOTES = Array.from({ length: 50 }, (_, i) => { const r = mulberry(i * 13 + 1); return [r() * 1000, r() * H, r() * TAU, 0.6 + r()]; });
const DROPS = Array.from({ length: 130 }, (_, i) => { const r = mulberry(i * 29 + 7); return [r() * 1100, r() * (H + 60), 0.6 + r() * 0.6]; });

export function drawWeather(ctx, camX, viewW, li, time, atm = atmosphere(timeOfDay(li, 0.3))) {
  if (atm.rain > 0.02) {
    ctx.strokeStyle = `rgba(210,190,255,${0.32 * Math.min(1, atm.rain * 1.4)})`; ctx.lineWidth = 1.2;
    ctx.beginPath();
    const n = Math.round(DROPS.length * Math.min(1, atm.rain));
    for (let d = 0; d < n; d++) {
      const [x0, y0, s] = DROPS[d];
      const y = (y0 + time * 900 * s) % (H + 60) - 30;
      let x = (x0 - camX * 0.4 * s - time * 260 * s) % 1100; if (x < 0) x += 1100;
      if (x > viewW) continue;
      ctx.moveTo(x, y); ctx.lineTo(x - 6 * s, y + 18 * s);
    }
    ctx.stroke();
  }
  if (atm.fog > 0.02) {
    ctx.globalAlpha = Math.min(1, atm.fog);
    for (let k = 0; k < 3; k++) {
      let x = (k * 520 - camX * 0.6 - time * 18) % 1560; if (x < -520) x += 1560;
      const g = ctx.createRadialGradient(x + 260, H - 60, 10, x + 260, H - 60, 300);
      g.addColorStop(0, 'rgba(160,210,255,0.10)'); g.addColorStop(1, 'rgba(160,210,255,0)');
      ctx.fillStyle = g; ctx.fillRect(x - 60, H - 360, 640, 420);
    }
    ctx.globalAlpha = 1;
  }
  if (atm.dust > 0.05) {
    for (const [x0, y0, ph, s] of MOTES) {
      let x = (x0 - camX * 0.5 * s - time * 12) % 1000; if (x < 0) x += 1000;
      if (x > viewW) continue;
      const y = y0 + Math.sin(time * 0.8 + ph) * 14;
      ctx.fillStyle = `rgba(255,200,140,${(0.18 + 0.15 * Math.sin(time * 2 + ph)) * atm.dust})`;
      ctx.fillRect(x, y, 1.6 * s, 1.6 * s);
    }
  }
}

// Power cables strung across the top of the frame, closer than the runner (parallax > 1).
export function drawForeground(ctx, camX, viewW, time, li = 0) {
  const world = (THEMES[li] || THEMES[0]).world;
  if (world === 'glass') return; // clean sky between towers
  if (world === 'harbour') return drawCraneBoom(ctx, camX, viewW, time);
  const span = 820, k = 1.18;
  const off = -((camX * k) % span);
  for (let x = off - span; x < viewW + span; x += span) {
    const idx = Math.round((x - off) / span + camX * k / span);
    ctx.strokeStyle = 'rgba(4,2,10,0.92)';
    for (let c = 0; c < 3; c++) {
      ctx.lineWidth = 2.2 - c * 0.4;
      ctx.beginPath(); ctx.moveTo(x, -6 + c * 9); ctx.quadraticCurveTo(x + span / 2, 58 + c * 11, x + span, -6 + c * 9); ctx.stroke();
    }
    if (rnd(idx, 3) < 0.5) { // festive bunting on some spans
      const cols = ['#e8344e', '#ffb547', '#5be3a1', '#8be9ff', '#c38bff'];
      for (let f = 1; f < 16; f++) {
        const u = f / 16, fx = x + span * u, fy = -6 + 4 * 32 * u * (1 - u) + 2;
        ctx.fillStyle = cols[f % 5]; ctx.globalAlpha = 0.8;
        ctx.save(); ctx.translate(fx, fy); ctx.rotate(Math.sin(time * 3 + f) * 0.15);
        ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.lineTo(0, 13); ctx.closePath(); ctx.fill(); ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
  }
}

// Colour grade for the time of day, laid over the finished scene (characters included).
export function drawLightGrade(ctx, W, atm) {
  const [r, g, b, a] = atm.light;
  if (a < 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = atm.sun > 0.5 || atm.T < 0.1 ? 'soft-light' : 'multiply';
  ctx.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${a})`;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

export function drawVignette(ctx, W, strength = 0.5) {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.7);
  g.addColorStop(0, 'rgba(4,2,12,0)'); g.addColorStop(1, `rgba(4,2,12,${strength})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

// ================================================================ the three worlds
// Old City Bazaar, Glass Tower District and Storm Harbour each get their own skyline, building
// fronts, rooftop objects, gaps, sky details and foreground. Shared helpers live above.

function archPath(ctx, x, y, w, h) { // window with a rounded (Mughal-style) arch on top
  const r = w / 2;
  ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x, y + r); ctx.arc(x + r, y + r, r, Math.PI, 0); ctx.lineTo(x + w, y + h); ctx.closePath();
}

// ---------------------------------------------------------------- skylines
function makeGlassLayer(seed, base, wins, minH, maxH, density, near) {
  const c = document.createElement('canvas'); c.width = 1400; c.height = LH;
  const g = c.getContext('2d'), r = mulberry(seed);
  c.beacons = [];
  let x = -10;
  while (x < 1400) {
    const w = 36 + r() * 80, h = Math.min(LH - 30, minH * 1.25 + r() * (maxH - minH) * 1.5), y = LH - h;
    const lg = g.createLinearGradient(x, 0, x + w, 0); // glass: lighter on the moon side
    lg.addColorStop(0, mixHex(base, '#9fd8ff', 0.16)); lg.addColorStop(1, base);
    g.fillStyle = lg; g.fillRect(x, y, w, h + 1);
    const top = r();
    g.fillStyle = base;
    if (top < 0.3) { // spire with a beacon
      g.fillRect(x + w / 2 - 1.5, y - 50, 3, 51); c.beacons.push([x + w / 2, y - 52, r()]);
    } else if (top < 0.55) { // slanted crown
      g.beginPath(); g.moveTo(x, y + 1); g.lineTo(x + w, y - 30); g.lineTo(x + w, y + 1); g.fill();
    } else if (top < 0.75) { // stepped top
      g.fillRect(x + w * 0.15, y - 18, w * 0.7, 19); g.fillRect(x + w * 0.32, y - 34, w * 0.36, 17);
    }
    // floor lines and lit office floors
    for (let wy = y + 6; wy < LH - 4; wy += near ? 9 : 7) {
      const lit = r() < density * 1.4;
      g.fillStyle = lit ? wins[(r() * wins.length) | 0] : 'rgba(255,255,255,0.06)';
      g.globalAlpha = lit ? 0.35 + r() * 0.3 : 1;
      g.fillRect(x + 3, wy, w - 6, lit ? 3 : 1);
    }
    g.globalAlpha = 1;
    if (r() < 0.35) { // vertical LED strip up the corner
      g.fillStyle = ['#5ff2ff', '#b48cff', '#ff6ad5'][(r() * 3) | 0]; g.globalAlpha = 0.55; g.fillRect(x + w - 4, y, 2, h); g.globalAlpha = 1;
    }
    x += w + 6 + r() * 30;
  }
  return c;
}

function makeHarbourLayer(seed, base, wins, layerNo) {
  const c = document.createElement('canvas'); c.width = 1400; c.height = LH;
  const g = c.getContext('2d'), r = mulberry(seed);
  c.beacons = [];
  g.fillStyle = base;
  if (layerNo === 0) { // the far shore: low town and hills that sit just above the sea line
    let x = -10;
    while (x < 1400) {
      const w = 30 + r() * 90, h = 270 + r() * 50;
      g.fillRect(x, LH - h, w, h + 1);
      for (let wy = LH - h + 6; wy < LH - 250; wy += 6) for (let wx = x + 3; wx < x + w - 3; wx += 6) if (r() < 0.12) { g.fillStyle = wins[0]; g.globalAlpha = 0.5; g.fillRect(wx, wy, 2, 2); g.globalAlpha = 1; g.fillStyle = base; }
      x += w + (r() < 0.4 ? 20 + r() * 60 : 0);
    }
    return c;
  }
  let x = -20;
  while (x < 1400) {
    if (layerNo === 1 && r() < 0.55) { // gantry crane: legs, boom reaching out to sea, machinery house
      const ch = 360 + r() * 90, cy = LH - ch, cw = 70;
      g.strokeStyle = base; g.lineWidth = 5;
      g.beginPath(); g.moveTo(x, LH); g.lineTo(x + 10, cy + 40); g.moveTo(x + cw, LH); g.lineTo(x + cw - 10, cy + 40);
      g.moveTo(x + 10, cy + 40); g.lineTo(x + cw - 10, cy + 40); g.moveTo(x + 4, LH - 80); g.lineTo(x + cw - 4, LH - 80); g.stroke();
      g.lineWidth = 2; g.beginPath(); g.moveTo(x + 6, LH - 80); g.lineTo(x + cw - 12, cy + 40); g.stroke();
      g.fillRect(x - 160, cy + 30, cw + 220, 9);             // boom
      g.lineWidth = 1.5; g.beginPath(); g.moveTo(x + cw / 2, cy - 10); g.lineTo(x - 150, cy + 30); g.moveTo(x + cw / 2, cy - 10); g.lineTo(x + cw + 50, cy + 30); g.stroke();
      g.fillRect(x + cw / 2 - 3, cy - 12, 6, 44);            // A-frame mast
      g.fillRect(x + 8, cy + 18, 34, 14);                    // machinery house
      g.fillRect(x - 90, cy + 39, 4, 30 + r() * 60);         // hoist cable + spreader
      c.beacons.push([x + cw / 2, cy - 14, r()]);
      x += cw + 140 + r() * 120;
    } else if (layerNo === 1) { // a container ship: long hull, stacked boxes, bridge tower
      const sw = 260 + r() * 160, hullY = LH - 228;
      g.beginPath(); g.moveTo(x, hullY); g.lineTo(x + sw, hullY); g.lineTo(x + sw - 18, hullY + 30); g.lineTo(x + 14, hullY + 30); g.fill();
      for (let k = x + 40; k < x + sw - 70; k += 22) { const st = 1 + ((r() * 3) | 0); g.fillRect(k, hullY - st * 12, 20, st * 12); }
      g.fillRect(x + sw - 60, hullY - 62, 34, 62); g.fillRect(x + sw - 66, hullY - 66, 46, 6);
      c.beacons.push([x + sw - 43, hullY - 70, r()]);
      x += sw + 60 + r() * 100;
    } else { // near: stacks of containers and lamp masts on the quay
      const w = 60 + r() * 140, rows = 1 + ((r() * 4) | 0), h = rows * 26;
      g.fillRect(x, LH - h, w, h + 1);
      g.fillStyle = 'rgba(255,255,255,0.06)';
      for (let k = 1; k < rows; k++) g.fillRect(x, LH - k * 26, w, 1.5);
      for (let k = x + 5; k < x + w; k += 5) g.fillRect(k, LH - h, 1, h);
      g.fillStyle = base;
      if (r() < 0.35) { const mx = x + w + 10, mh = 150 + r() * 60; g.fillRect(mx, LH - mh, 3, mh); g.fillRect(mx - 8, LH - mh, 19, 4); c.beacons.push([mx + 1, LH - mh - 3, r()]); }
      x += w + 18 + r() * 40;
    }
  }
  return c;
}

// ---------------------------------------------------------------- sky details
const KITES = Array.from({ length: 5 }, (_, i) => { const r = mulberry(i * 91 + 4); return { x: r() * 1500, y: 70 + r() * 130, s: 0.6 + r() * 0.6, c: ['#ff5a6e', '#ffc23a', '#5be3a1', '#8be9ff', '#ff8a3d'][i], ph: r() * TAU }; });
function drawKites(ctx, camX, camY, viewW, time, atm) { // paper kites over the old city at sunset
  const a = 0.75 * (1 - atm.rain) * (0.4 + 0.6 * Math.min(1, atm.sun + 0.5));
  if (a < 0.05) return;
  for (const k of KITES) {
    let x = (k.x - camX * 0.06 + Math.sin(time * 0.3 + k.ph) * 30) % 1500; if (x < -60) x += 1500;
    if (x > viewW + 60) continue;
    const y = k.y + Math.sin(time * 1.3 + k.ph) * 8 - camY * 0.05, s = 14 * k.s, tilt = Math.sin(time * 1.7 + k.ph) * 0.25;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y); ctx.rotate(tilt);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(0, s); ctx.quadraticCurveTo(-40, 120, -90, 260); ctx.stroke();   // string down to a rooftop
    ctx.fillStyle = k.c; ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.8, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.8, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(0, s); ctx.lineTo(s * 0.8, 0); ctx.fill();
    ctx.strokeStyle = k.c; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, s);
    for (let q = 1; q <= 4; q++) ctx.lineTo(Math.sin(time * 4 + q + k.ph) * 4, s + q * 7); ctx.stroke();      // tail
    ctx.restore();
  }
}

function drawPlane(ctx, camY, viewW, time, atm) { // a jet crossing high above the towers, lights blinking
  const cycle = 26, u = (time % cycle) / cycle, x = viewW * 1.1 - u * viewW * 1.3, y = 60 + Math.sin(time * 0.05) * 10 - camY * 0.03;
  if (atm.sun > 0.6) return;
  ctx.fillStyle = 'rgba(220,235,255,0.6)'; ctx.fillRect(x, y, 2, 2);
  if (Math.sin(time * 6) > 0.6) { ctx.fillStyle = '#ff4a5a'; ctx.fillRect(x - 6, y + 1, 2, 2); glow(ctx, x - 5, y + 2, 8, '255,74,90', 0.5); }
  if (Math.sin(time * 6 + 2) > 0.7) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x + 6, y + 1, 2, 2); glow(ctx, x + 7, y + 2, 8, '255,255,255', 0.5); }
}

function drawSea(ctx, camX, camY, viewW, time, atm) { // the harbour: sea from the far shore down, and a lighthouse
  const hy = H + 30 - 255 - camY * 0.07 * 1.2;
  const sg = ctx.createLinearGradient(0, hy, 0, H + 60);
  sg.addColorStop(0, mixHex('#3d5a7d', '#8a6a8a', 0.4 * atm.sun)); sg.addColorStop(0.35, '#1c3350'); sg.addColorStop(1, '#0b1422');
  ctx.fillStyle = sg; ctx.fillRect(0, hy, viewW, H + 80 - hy);
  ctx.strokeStyle = `rgba(${atm.hz},0.25)`; ctx.lineWidth = 1; // wave glints, faster near the shore
  for (let k = 0; k < 24; k++) {
    const yy = hy + 6 + k * k * 0.55;
    let x = ((k * 137) - camX * (0.08 + k * 0.004) - time * (10 + k)) % 180; if (x < 0) x += 180;
    ctx.beginPath();
    for (let xx = x - 180; xx < viewW; xx += 180) { ctx.moveTo(xx, yy); ctx.lineTo(xx + 30 + k, yy); }
    ctx.stroke();
  }
  // lighthouse on the far shore with a sweeping beam
  let lx = (1100 - camX * 0.07) % 1800; if (lx < -100) lx += 1800;
  if (lx < viewW + 100) {
    const ly = hy - 6;
    ctx.fillStyle = '#1e1c2b'; ctx.beginPath(); ctx.moveTo(lx - 9, ly); ctx.lineTo(lx - 5, ly - 70); ctx.lineTo(lx + 5, ly - 70); ctx.lineTo(lx + 9, ly); ctx.fill();
    ctx.fillStyle = '#c6394a'; ctx.fillRect(lx - 7, ly - 30, 14, 8); ctx.fillRect(lx - 6, ly - 55, 12, 7);
    ctx.fillStyle = '#ffe6a8'; ctx.fillRect(lx - 5, ly - 80, 10, 9); glow(ctx, lx, ly - 76, 30, '255,230,168', 0.6);
    const a = time * 1.1, len = 700, dir = Math.cos(a);
    if (Math.abs(dir) > 0.15) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const ex = lx + dir * len, bg = ctx.createLinearGradient(lx, 0, ex, 0);
      bg.addColorStop(0, `rgba(255,236,190,${0.28 * (1 - atm.sun)})`); bg.addColorStop(1, 'rgba(255,236,190,0)');
      ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(lx, ly - 76); ctx.lineTo(ex, ly - 76 - 40 * Math.abs(dir)); ctx.lineTo(ex, ly - 76 + 30 * Math.abs(dir)); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
}

// ---------------------------------------------------------------- building fronts
function drawGlassFront(ctx, b, sx, bottom, vx0, vx1, t, time, camX) {
  const x0 = Math.max(sx, vx0), x1 = Math.min(sx + b.w, vx1);
  if (x1 <= x0) return;
  // the glass reflects the sky: a cool vertical gradient
  const gg = ctx.createLinearGradient(0, b.top, 0, H + 60);
  gg.addColorStop(0, 'rgba(150,210,255,0.22)'); gg.addColorStop(0.5, 'rgba(60,120,190,0.08)'); gg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gg; ctx.fillRect(x0, b.top, x1 - x0, bottom - b.top);
  // lit office floors and dark ones, split by mullions
  const bay = 34, fl = 30;
  for (let wy = b.top + 14, row = 0; wy < Math.min(bottom, H + 60); wy += fl, row++) {
    const lit = rnd(b.seed, row, 3) < 0.38, col = t.win[(row + (b.seed | 0)) % t.win.length];
    if (lit) { ctx.fillStyle = `rgba(${hexRgb(col)},0.32)`; ctx.fillRect(x0, wy, x1 - x0, fl - 8); }
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x0, wy + fl - 8, x1 - x0, 8); // floor slab
    if (lit) for (let wx = sx + 10 + ((row * 7) % 3) * bay; wx < x1; wx += bay * 3) if (wx > x0 - 20 && rnd(b.seed, row, wx | 0) < 0.4) { // desks, people
      ctx.fillStyle = 'rgba(10,20,40,0.55)'; ctx.fillRect(wx, wy + fl - 18, 14, 10); ctx.beginPath(); ctx.arc(wx + 7, wy + fl - 22, 3, 0, TAU); ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(160,210,255,0.16)';
  for (let wx = sx + bay; wx < sx + b.w; wx += bay) if (wx > x0 && wx < x1) ctx.fillRect(wx, b.top, 1.5, bottom - b.top);
  // moving reflection streaks: they slide as the camera moves, which sells the glass
  ctx.save(); ctx.beginPath(); ctx.rect(x0, b.top, x1 - x0, bottom - b.top); ctx.clip();
  ctx.fillStyle = 'rgba(200,235,255,0.08)';
  for (let k = 0; k < 3; k++) {
    const rx = sx + ((k * 260 + camX * 0.35) % (b.w + 300)) - 150;
    ctx.beginPath(); ctx.moveTo(rx, b.top); ctx.lineTo(rx + 70, b.top); ctx.lineTo(rx - 90, bottom); ctx.lineTo(rx - 160, bottom); ctx.fill();
  }
  ctx.restore();
}

const CONTAINER_TAGS = ['OCEANIC', 'RG LINES', 'HARBOR 7', 'BLUEWAVE', 'TRANSPAC', 'NORTHSTAR'];
function drawContainerFront(ctx, b, sx, bottom, vx0, vx1, t, time) {
  const rowH = 58;
  for (let y = b.top, row = 0; y < Math.min(bottom, H + 80); y += rowH, row++) {
    let x = sx, col = 0;
    while (x < sx + b.w) {
      const long = rnd(b.seed, row, col + 40) < 0.6, w = Math.min(long ? 236 : 116, sx + b.w - x);
      if (x + w > vx0 && x < vx1) {
        const c = t.facade[(rnd(b.seed, row, col) * t.facade.length) | 0];
        const cg = ctx.createLinearGradient(0, y, 0, y + rowH);
        cg.addColorStop(0, mixHex(c, '#ffffff', 0.12)); cg.addColorStop(1, mixHex(c, '#000000', 0.35));
        ctx.fillStyle = cg; ctx.fillRect(x + 1, y + 1, w - 2, rowH - 2);
        ctx.fillStyle = 'rgba(0,0,0,0.22)'; // corrugation ridges
        for (let k = x + 6; k < x + w - 6; k += 7) ctx.fillRect(k, y + 5, 2, rowH - 10);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        for (let k = x + 9; k < x + w - 6; k += 7) ctx.fillRect(k, y + 5, 1, rowH - 10);
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x, y, w, 4); ctx.fillRect(x, y + rowH - 4, w, 4); // rails
        ctx.fillStyle = '#23252e'; ctx.fillRect(x, y, 6, 6); ctx.fillRect(x + w - 6, y, 6, 6); ctx.fillRect(x, y + rowH - 6, 6, 6); ctx.fillRect(x + w - 6, y + rowH - 6, 6, 6);
        if (rnd(b.seed, row, col + 9) < 0.45 && w > 150) {
          ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = '900 17px "Big Shoulders Stencil Display", Impact, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(CONTAINER_TAGS[(rnd(b.seed, row, col + 3) * CONTAINER_TAGS.length) | 0], x + w / 2, y + rowH / 2 + 6);
        } else if (w <= 120) { // door end: locking bars
          ctx.fillStyle = 'rgba(0,0,0,0.4)'; for (let k = 0; k < 4; k++) ctx.fillRect(x + 18 + k * 24, y + 6, 3, rowH - 12);
        }
      }
      x += w; col++;
    }
  }
  // rain sheen running down the stack
  if (time) { ctx.fillStyle = 'rgba(200,220,255,0.05)'; for (let k = 0; k < 4; k++) { const rx = sx + rnd(b.seed, 70, k) * b.w; if (rx > vx0 && rx < vx1) ctx.fillRect(rx, b.top + 4, 2, (bottom - b.top) * (0.3 + rnd(b.seed, 71, k) * 0.5)); } }
}

// ---------------------------------------------------------------- what is between buildings
function drawTrafficBelow(ctx, x0, x1, camX) { // light trails of traffic far below the towers
  const now = performance.now() / 1000;
  ctx.save(); ctx.beginPath(); ctx.rect(x0, H - 40, x1 - x0, 160); ctx.clip();
  for (let lane = 0; lane < 3; lane++) {
    const y = H + 10 + lane * 14, dir = lane % 2 ? 1 : -1, col = lane % 2 ? '255,70,70' : '255,240,200';
    for (let k = 0; k < 6; k++) {
      let x = (k * 90 + dir * now * (120 + lane * 40) - camX * 0.9) % 540; if (x < 0) x += 540;
      ctx.fillStyle = `rgba(${col},0.7)`; ctx.fillRect(x0 + x - 270 + (x1 - x0) / 2, y, 24, 2);
      glow(ctx, x0 + x - 258 + (x1 - x0) / 2, y + 1, 14, col, 0.25);
    }
  }
  ctx.restore();
}

function drawWaterBelow(ctx, x0, x1, camX) { // dark sea water between the container stacks
  const now = performance.now() / 1000, wy = H - 10;
  const wg = ctx.createLinearGradient(0, wy, 0, H + 120);
  wg.addColorStop(0, '#14324a'); wg.addColorStop(1, '#040c16');
  ctx.fillStyle = wg; ctx.fillRect(x0, wy, x1 - x0, H + 120 - wy);
  ctx.strokeStyle = 'rgba(170,220,255,0.35)'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = x0; x <= x1; x += 6) { const y = wy + Math.sin(x * 0.05 + now * 2 + camX * 0.002) * 3; x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  for (let k = 0; k < 5; k++) { const fx = x0 + ((k * 53 + now * 20) % Math.max(10, x1 - x0)); ctx.fillRect(fx, wy + 10 + k * 9, 10, 1.5); }
}

// ---------------------------------------------------------------- harbour foreground: a crane boom overhead
function drawCraneBoom(ctx, camX, viewW, time) {
  const span = 1500, k = 1.15, off = -((camX * k) % span);
  for (let x = off - span; x < viewW + span; x += span) {
    const bx = x + 300, bw = 900;
    if (bx > viewW || bx + bw < 0) continue;
    ctx.fillStyle = 'rgba(6,6,12,0.95)'; ctx.fillRect(bx, 6, bw, 6); ctx.fillRect(bx, 34, bw, 6);
    ctx.strokeStyle = 'rgba(6,6,12,0.95)'; ctx.lineWidth = 3; ctx.beginPath();
    for (let q = bx; q < bx + bw; q += 36) { ctx.moveTo(q, 12); ctx.lineTo(q + 18, 34); ctx.lineTo(q + 36, 12); }
    ctx.stroke();
    const tx = bx + 500 + Math.sin(time * 0.4) * 80, sw = Math.sin(time * 1.3) * 0.06; // trolley and a swinging hook
    ctx.fillRect(tx - 18, 38, 36, 12);
    ctx.save(); ctx.translate(tx, 50); ctx.rotate(sw);
    ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-6, 110); ctx.moveTo(6, 0); ctx.lineTo(6, 110); ctx.stroke();
    ctx.fillStyle = '#d9a21e'; ctx.fillRect(-16, 110, 32, 12); ctx.fillStyle = 'rgba(6,6,12,0.95)'; ctx.fillRect(-3, 122, 6, 10);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- rooftop objects for each world
function drawWorldProp(ctx, p, x, top, t, time) {
  const rim = t.rim;
  switch (p.kind) {
    // --- bazaar
    case 'plants': { // clay pots with plants and a marigold garland
      for (let k = 0; k < 3; k++) {
        const px = x + k * 22;
        ctx.fillStyle = '#7a3a22'; ctx.beginPath(); ctx.moveTo(px, top - 16); ctx.lineTo(px + 16, top - 16); ctx.lineTo(px + 13, top); ctx.lineTo(px + 3, top); ctx.fill();
        ctx.fillStyle = '#1f4a2a'; ctx.beginPath(); ctx.arc(px + 8, top - 22, 9 - k, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffa31a'; for (let f = 0; f < 3; f++) { ctx.beginPath(); ctx.arc(px + 4 + f * 4, top - 25 + (f % 2) * 4, 2, 0, TAU); ctx.fill(); }
      }
      break;
    }
    // --- glass towers
    case 'hvac': {
      ctx.fillStyle = '#16233a'; ctx.fillRect(x, top - 30, 66, 30);
      ctx.fillStyle = '#22324e'; ctx.fillRect(x, top - 30, 66, 4);
      for (let k = 0; k < 2; k++) {
        const cx = x + 17 + k * 32; ctx.strokeStyle = 'rgba(150,200,255,0.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(cx, top - 15, 10, 0, TAU); ctx.stroke();
        const a = time * 12 + k; ctx.beginPath(); ctx.moveTo(cx - Math.cos(a) * 9, top - 15 - Math.sin(a) * 9); ctx.lineTo(cx + Math.cos(a) * 9, top - 15 + Math.sin(a) * 9); ctx.stroke();
      }
      break;
    }
    case 'antenna': {
      ctx.strokeStyle = '#1a2840'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 15, top); ctx.lineTo(x + 15, top - 120); ctx.stroke();
      ctx.lineWidth = 1; ctx.beginPath(); for (let k = 1; k < 5; k++) { ctx.moveTo(x + 15 - 10 + k, top - 30 * k); ctx.lineTo(x + 15 + 10 - k, top - 30 * k); } ctx.stroke();
      if (Math.sin(time * 3 + p.s * 10) > 0) { ctx.fillStyle = '#ff3b4f'; ctx.beginPath(); ctx.arc(x + 15, top - 122, 3, 0, TAU); ctx.fill(); glow(ctx, x + 15, top - 122, 18, '255,59,79', 0.5); }
      break;
    }
    case 'helipad': { // painted circle and H on the roof, with edge lights
      ctx.save(); ctx.translate(x + 75, top - 4); ctx.scale(1, 0.18);
      ctx.strokeStyle = 'rgba(255,214,90,0.6)'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(0, 0, 60, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(-22, -30, 8, 60); ctx.fillRect(14, -30, 8, 60); ctx.fillRect(-14, -4, 28, 8);
      ctx.restore();
      for (let k = 0; k < 6; k++) { const lx = x + 75 + Math.cos(k / 6 * TAU) * 68; const on = Math.sin(time * 4 - k) > 0; ctx.fillStyle = on ? '#5be3a1' : '#1f5a40'; ctx.fillRect(lx - 1.5, top - 6 + Math.sin(k / 6 * TAU) * 10, 3, 3); }
      break;
    }
    case 'led': { // big LED screen cycling through adverts
      const ads = [['SKYBANK', '#5ff2ff'], ['NEON 5G', '#b48cff'], ['FLY TONIGHT', '#ff6ad5'], ['GLASS CO', '#ffd36e']];
      const [txt, col] = ads[(Math.floor(time / 3) + ((p.s * 4) | 0)) % ads.length];
      ctx.fillStyle = '#0a1324'; ctx.fillRect(x + 30, top - 64, 5, 64); ctx.fillRect(x + 130, top - 64, 5, 64);
      ctx.fillStyle = '#050a14'; ctx.fillRect(x, top - 140, 165, 76);
      ctx.fillStyle = `rgba(${hexRgb(col)},0.18)`; ctx.fillRect(x + 4, top - 136, 157, 68);
      ctx.fillStyle = col; ctx.globalAlpha = 0.85; ctx.font = '900 24px "Big Shoulders Stencil Display", Impact, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(txt, x + 82, top - 94); ctx.globalAlpha = 1;
      glow(ctx, x + 82, top - 100, 110, hexRgb(col), 0.12);
      break;
    }
    case 'cooling': { // cooling tower with a plume of steam
      ctx.fillStyle = '#142238'; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + 10, top - 50); ctx.lineTo(x + 70, top - 50); ctx.lineTo(x + 80, top); ctx.fill();
      ctx.strokeStyle = 'rgba(150,200,255,0.2)'; ctx.lineWidth = 1; for (let k = 1; k < 5; k++) { ctx.beginPath(); ctx.moveTo(x + 2 * k, top - k * 10); ctx.lineTo(x + 80 - 2 * k, top - k * 10); ctx.stroke(); }
      for (let k = 0; k < 4; k++) { const ph = (time * 0.5 + k / 4) % 1; ctx.fillStyle = `rgba(200,220,255,${0.12 * (1 - ph)})`; ctx.beginPath(); ctx.arc(x + 40 + ph * 20, top - 55 - ph * 70, 14 + ph * 22, 0, TAU); ctx.fill(); }
      break;
    }
    case 'railing': { // glass balustrade along the roof
      ctx.fillStyle = 'rgba(150,210,255,0.10)'; ctx.fillRect(x, top - 30, 160, 30);
      ctx.fillStyle = 'rgba(190,230,255,0.45)'; ctx.fillRect(x, top - 31, 160, 2);
      ctx.fillStyle = 'rgba(190,230,255,0.25)'; for (let k = 0; k <= 160; k += 40) ctx.fillRect(x + k, top - 31, 2, 31);
      break;
    }
    // --- harbour: what is really on top of a container stack
    case 'twistlock': { // the cone-shaped locks left on container corners
      ctx.fillStyle = '#7d8590'; for (const k of [0, 18]) { ctx.beginPath(); ctx.moveTo(x + k, top); ctx.lineTo(x + k + 3, top - 9); ctx.lineTo(x + k + 9, top - 9); ctx.lineTo(x + k + 12, top); ctx.fill(); ctx.fillStyle = '#5a616b'; ctx.fillRect(x + k + 4, top - 12, 4, 3); ctx.fillStyle = '#7d8590'; }
      break;
    }
    case 'lashing': { // lashing bars lying on the roof, one leaning on a turnbuckle
      ctx.strokeStyle = '#4a4f58'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, top - 2); ctx.lineTo(x + 46, top - 2); ctx.moveTo(x + 2, top - 6); ctx.lineTo(x + 44, top - 5); ctx.stroke();
      ctx.fillStyle = '#c99a1e'; ctx.fillRect(x + 30, top - 14, 6, 12);
      break;
    }
    case 'vent': { // small vent on a refrigerated container
      ctx.fillStyle = '#c9ced6'; ctx.fillRect(x, top - 10, 24, 10); ctx.fillStyle = '#7d8590'; for (let k = 0; k < 4; k++) ctx.fillRect(x + 3 + k * 5, top - 8, 2, 6);
      break;
    }
    case 'bollard': {
      ctx.fillStyle = '#20232b'; ctx.fillRect(x + 4, top - 18, 16, 18); ctx.beginPath(); ctx.ellipse(x + 12, top - 18, 11, 4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e0b020'; ctx.fillRect(x + 4, top - 11, 16, 3);
      break;
    }
    case 'drums': { // oil drums, one tipped over
      const cols = ['#2d6fa8', '#b33a2a', '#2f7d4a'];
      for (let k = 0; k < 2; k++) {
        const dx = x + k * 20; ctx.fillStyle = cols[(k + ((p.s * 3) | 0)) % 3]; ctx.fillRect(dx, top - 26, 18, 26);
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(dx, top - 18, 18, 2); ctx.fillRect(dx, top - 9, 18, 2);
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(dx + 3, top - 26, 2, 26);
      }
      ctx.fillStyle = cols[((p.s * 3) | 0) % 3]; ctx.save(); ctx.translate(x + 50, top - 9); ctx.fillRect(-13, -9, 26, 18); ctx.restore();
      break;
    }
    case 'hook': { // crane hook hanging from above, swaying in the wind
      const sw = Math.sin(time * 1.2 + p.s * 6) * 10;
      ctx.strokeStyle = '#15161d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 20, top - 300); ctx.lineTo(x + 20 + sw, top - 70); ctx.stroke();
      ctx.fillStyle = '#d9a21e'; ctx.fillRect(x + 12 + sw, top - 70, 16, 12);
      ctx.strokeStyle = '#d9a21e'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x + 20 + sw, top - 46, 8, -Math.PI / 2, Math.PI * 0.9); ctx.stroke();
      break;
    }
    case 'beacon': { // rotating amber warning light
      ctx.fillStyle = '#20232b'; ctx.fillRect(x + 6, top - 14, 8, 14);
      ctx.fillStyle = '#ffb020'; ctx.fillRect(x + 4, top - 22, 12, 8);
      const a = Math.cos(time * 5 + p.s * 9);
      if (a > 0) glow(ctx, x + 10, top - 18, 40, '255,176,32', 0.45 * a);
      break;
    }
    case 'buoy': { // life ring on a post
      ctx.fillStyle = '#20232b'; ctx.fillRect(x + 12, top - 40, 4, 40);
      ctx.strokeStyle = '#ff6a2a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x + 14, top - 40, 10, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#f1eee6'; ctx.lineWidth = 5; for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(x + 14, top - 40, 10, k * Math.PI / 2, k * Math.PI / 2 + 0.4); ctx.stroke(); }
      break;
    }
    case 'rope': { // coiled mooring rope
      ctx.strokeStyle = '#a8875a'; ctx.lineWidth = 3;
      for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.ellipse(x + 20, top - 3 - k * 3.5, 18 - k * 2, 4, 0, 0, TAU); ctx.stroke(); }
      break;
    }
  }
}

// ================================================================ hurdles for each world
// Same footprint as the shared crate / barrier / sign (so AI-built sections still validate),
// different objects in each world. Each returns true when it drew the hurdle.
const shadowAt = (ctx, x, w, y) => { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x + w / 2 + 6, y, w * 0.75, 4, 0, 0, TAU); ctx.fill(); };

function cartons(ctx, x, w, y2, h, tape, label) { // a stack of taped cardboard boxes
  const rows = [[x - 4, y2 - h * 0.55, w * 0.62, h * 0.55], [x + w * 0.5, y2 - h * 0.48, w * 0.6, h * 0.48], [x + 2, y2 - h, w * 0.78, h * 0.45]];
  for (const [bx, by, bw, bh] of rows) {
    const g = ctx.createLinearGradient(bx, by, bx + bw, by + bh); g.addColorStop(0, '#c99c6a'); g.addColorStop(1, '#8e6640');
    ctx.fillStyle = g; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = 'rgba(60,35,15,0.35)'; ctx.fillRect(bx, by, bw, 2); ctx.fillRect(bx + bw / 2 - 0.5, by, 1, bh * 0.35);
    ctx.fillStyle = tape; ctx.fillRect(bx + bw / 2 - 3, by, 6, bh * 0.4);
  }
  ctx.fillStyle = 'rgba(40,25,10,0.55)'; ctx.font = '800 7px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(label, rows[0][0] + rows[0][2] / 2, rows[0][1] + rows[0][3] * 0.8);
}

function drawBazaarObstacle(ctx, o, x, w, b, time) {
  const y = o.y1, h = o.y2 - o.y1;
  if (o.type === 'crate') { // shop stock kept on the roof: taped cardboard cartons
    shadowAt(ctx, x, w, o.y2); cartons(ctx, x, w, o.y2, h, '#c9b48a', ['FRAGILE', 'SOAP', 'BISCUIT'][o.id % 3]);
    return true;
  }
  if (o.type === 'barrier') { // the black plastic water tank every terrace has, on a brick base
    shadowAt(ctx, x, w, o.y2);
    const tw = w + 20, tx = x - 10, base = 12;
    ctx.fillStyle = '#8a4a32'; ctx.fillRect(tx + 2, o.y2 - base, tw - 4, base);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 3; k++) ctx.fillRect(tx + 2, o.y2 - base + k * 4, tw - 4, 1);
    const ty = y + 4, th = h - base - 4;
    const g = ctx.createLinearGradient(tx, 0, tx + tw, 0); g.addColorStop(0, '#3a3a3e'); g.addColorStop(0.35, '#1c1c20'); g.addColorStop(1, '#0c0c0e');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(tx, ty + 6); ctx.lineTo(tx + tw, ty + 6); ctx.lineTo(tx + tw - 2, ty + th); ctx.lineTo(tx + 2, ty + th); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1.5; for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(tx + 1, ty + 6 + k * th / 4); ctx.lineTo(tx + tw - 1, ty + 6 + k * th / 4); ctx.stroke(); }
    ctx.fillStyle = '#26262a'; ctx.beginPath(); ctx.ellipse(tx + tw / 2, ty + 6, tw / 2, 5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.ellipse(tx + tw / 2, ty + 2, 8, 3, 0, 0, TAU); ctx.fill(); ctx.fillRect(tx + tw / 2 - 8, ty + 2, 16, 4); // lid
    ctx.strokeStyle = '#9aa0a8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(tx + tw - 4, ty + th - 6); ctx.lineTo(tx + tw + 8, ty + th - 6); ctx.lineTo(tx + tw + 8, o.y2); ctx.stroke(); // outlet pipe
    ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(tx + 4, ty + 10, 3, th - 16);
    return true;
  }
  if (o.type === 'sign') { // washing drying on the line: a bedsheet and a sari, pegged and moving in the breeze
    ctx.fillStyle = '#6b6f78'; ctx.fillRect(x - 6, y - 30, 3, b.top - y + 30); ctx.fillRect(x + w + 3, y - 30, 3, b.top - y + 30);
    ctx.strokeStyle = '#cfd3da'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x - 5, y - 2); ctx.quadraticCurveTo(x + w / 2, y + 4, x + w + 5, y - 2); ctx.stroke();
    const cloth = (cx, cw, col, trim, len) => {
      const sway = Math.sin(time * 1.8 + cx * 0.05 + o.id) * 4;
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(cx, y + 1); ctx.lineTo(cx + cw, y + 1);
      ctx.quadraticCurveTo(cx + cw + sway * 0.6, y + len * 0.6, cx + cw + sway, y + len); ctx.lineTo(cx + sway, y + len); ctx.quadraticCurveTo(cx + sway * 0.4, y + len * 0.5, cx, y + 1); ctx.fill();
      if (trim) { ctx.fillStyle = trim; ctx.fillRect(cx + sway, y + len - 8, cw, 6); }
      ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(cx + cw * 0.4 + sway * 0.5, y + 4, 2, len - 8);
      ctx.fillStyle = '#e8d9b0'; ctx.fillRect(cx + 3, y - 3, 3, 7); ctx.fillRect(cx + cw - 6, y - 3, 3, 7); // pegs
    };
    const len = o.y2 - y - 6;
    cloth(x - 2, w * 0.55, ['#f1e6d2', '#d8e8f4', '#f4dfe6'][o.id % 3], null, len);
    cloth(x + w * 0.55, w * 0.48, ['#e0335a', '#1f8a70', '#f2a516'][o.id % 3], '#ffd36e', len);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(x + w / 2, b.top - 1, w * 0.6, 4, 0, 0, TAU); ctx.fill();
    return true;
  }
  return false;
}

function drawGlassObstacle(ctx, o, x, w, b, time) {
  const y = o.y1, h = o.y2 - o.y1;
  if (o.type === 'crate') { // a delivery pallet of boxed supplies, shrink-wrapped
    shadowAt(ctx, x, w, o.y2);
    ctx.fillStyle = '#9a7650'; ctx.fillRect(x - 4, o.y2 - 6, w + 8, 6); ctx.fillStyle = '#4a3622'; for (const k of [0, 0.45, 0.9]) ctx.fillRect(x - 4 + (w + 4) * k, o.y2 - 4, 4, 4);
    cartons(ctx, x, w, o.y2 - 6, h - 6, '#3b6ea8', ['SUPPLY', 'PAPER', 'PARTS'][o.id % 3]);
    ctx.fillStyle = 'rgba(220,240,255,0.18)'; ctx.fillRect(x - 3, y + 2, w + 6, h - 8);       // film
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x + 2, y + 6, 2, h - 18);
    return true;
  }
  if (o.type === 'barrier') { // an AC condenser unit: big fan on top, coil grille on the side
    shadowAt(ctx, x, w, o.y2);
    const ux = x - 12, uw = w + 24;
    const g = ctx.createLinearGradient(ux, 0, ux + uw, 0); g.addColorStop(0, '#b9c3cf'); g.addColorStop(1, '#6f7b8a');
    ctx.fillStyle = g; ctx.fillRect(ux, y + 6, uw, h - 6);
    ctx.fillStyle = 'rgba(30,40,55,0.55)'; for (let k = y + 14; k < o.y2 - 8; k += 4) ctx.fillRect(ux + 4, k, uw - 8, 1.5); // coil grille
    ctx.fillStyle = '#3a4452'; ctx.fillRect(ux - 2, y + 2, uw + 4, 6);
    ctx.fillStyle = '#20262f'; ctx.beginPath(); ctx.ellipse(ux + uw / 2, y + 3, uw * 0.38, 3, 0, 0, TAU); ctx.fill();
    const a = time * 20 + o.id; ctx.strokeStyle = 'rgba(200,215,230,0.6)'; ctx.lineWidth = 2; // spinning fan seen edge-on
    ctx.beginPath(); ctx.moveTo(ux + uw / 2 - Math.cos(a) * uw * 0.3, y + 3); ctx.lineTo(ux + uw / 2 + Math.cos(a) * uw * 0.3, y + 3); ctx.stroke();
    ctx.fillStyle = '#4a5462'; ctx.fillRect(ux + 2, o.y2 - 3, 6, 3); ctx.fillRect(ux + uw - 8, o.y2 - 3, 6, 3);
    ctx.strokeStyle = '#2a2f38'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ux + uw, o.y2 - 14); ctx.lineTo(ux + uw + 12, o.y2 - 14); ctx.lineTo(ux + uw + 12, o.y2); ctx.stroke(); // pipes
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(ux, y + 8, uw, 1);
    return true;
  }
  if (o.type === 'sign') { // window-cleaning cradle hanging from the tower's maintenance arm; it winches up and down
    const lift = cradleLift(o, time), dy = -lift * 125, top = y + dy, bot = o.y2 + dy;
    ctx.fillStyle = '#2a3446'; ctx.fillRect(x - 30, y - 150, w + 60, 8);                     // the arm overhead
    ctx.fillStyle = '#ffcf3a'; ctx.fillRect(x - 30, y - 150, 10, 8); ctx.fillRect(x + w + 20, y - 150, 10, 8);
    const rail = bot - 62; // the cradle itself is a waist-high railing on a platform, hung on two wire ropes
    ctx.strokeStyle = '#1a1f2a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + 8, y - 142); ctx.lineTo(x + 8, rail); ctx.moveTo(x + w - 8, y - 142); ctx.lineTo(x + w - 8, rail); ctx.stroke();
    ctx.fillStyle = '#3c4656'; ctx.fillRect(x + 2, rail - 10, 12, 10); ctx.fillRect(x + w - 14, rail - 10, 12, 10); // hoist motors
    ctx.strokeStyle = '#d7dde6'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x, rail); ctx.lineTo(x + w, rail); ctx.moveTo(x, rail + 22); ctx.lineTo(x + w, rail + 22); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); for (let k = x; k <= x + w; k += 21) { ctx.moveTo(k, rail); ctx.lineTo(k, bot - 14); } ctx.stroke();
    ctx.fillStyle = 'rgba(180,200,220,0.10)'; ctx.fillRect(x, rail, w, bot - 14 - rail);
    ctx.fillStyle = '#ffcf3a'; ctx.fillRect(x - 4, bot - 16, w + 8, 10);
    ctx.fillStyle = '#1a1a1a'; for (let k = x - 4; k < x + w + 4; k += 10) ctx.fillRect(k, bot - 16, 5, 10);
    ctx.fillStyle = '#3c4656'; ctx.fillRect(x + 6, bot - 6, w - 12, 4);
    ctx.fillStyle = '#2f7de0'; ctx.fillRect(x + w - 22, bot - 32, 12, 14);                    // bucket
    ctx.fillStyle = '#c9d2dc'; ctx.fillRect(x + 8, bot - 36, 3, 18); ctx.fillRect(x + 4, bot - 38, 12, 3); // squeegee
    const moving = lift > 0 && lift < 1, blink = Math.sin(time * 10) > 0;
    ctx.fillStyle = moving && blink ? '#ffb020' : '#5a3a08'; ctx.fillRect(x + w / 2 - 4, rail - 6, 8, 5);
    if (moving && blink) glow(ctx, x + w / 2, rail - 4, 30, '255,176,32', 0.5);
    const clear = lift >= 0.7;
    ctx.fillStyle = clear ? 'rgba(125,255,154,0.22)' : 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + w / 2, b.top - 1, w * 0.7, 5, 0, 0, TAU); ctx.fill();
    return true;
  }
  return false;
}

function drawHarbourObstacle(ctx, o, x, w, b, time) {
  const y = o.y1, h = o.y2 - o.y1;
  if (o.type === 'barrier') { // a yellow steel cage of lashing gear, craned up onto the stack
    shadowAt(ctx, x, w, o.y2);
    const cx = x - 10, cw = w + 20;
    ctx.fillStyle = 'rgba(40,40,46,0.85)'; for (let k = 0; k < 5; k++) ctx.fillRect(cx + 6 + k * 6, y + 10, 2.5, h - 12); // lashing rods inside
    ctx.strokeStyle = '#e2b21c'; ctx.lineWidth = 3; ctx.strokeRect(cx, y + 4, cw, h - 4);
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(226,178,28,0.7)';
    ctx.beginPath(); for (let k = cx + 8; k < cx + cw; k += 8) { ctx.moveTo(k, y + 4); ctx.lineTo(k, o.y2); } for (let k = y + 12; k < o.y2; k += 8) { ctx.moveTo(cx, k); ctx.lineTo(cx + cw, k); } ctx.stroke();
    ctx.fillStyle = '#e2b21c'; ctx.fillRect(cx - 2, y, 6, 6); ctx.fillRect(cx + cw - 4, y, 6, 6);  // lifting eyes
    ctx.fillStyle = '#1a1a1a'; ctx.font = '800 8px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#e2b21c'; ctx.fillRect(cx + 4, o.y2 - 16, cw - 8, 10);
    ctx.fillStyle = '#1a1a1a'; ctx.fillText('LASHING', cx + cw / 2, o.y2 - 8);
    return true;
  }
  if (o.type === 'sign') { // a container slung from a crane, swaying just inside its footprint
    const sway = Math.sin(time * 1.3 + o.id) * 6, cx = x + sway;
    ctx.strokeStyle = '#15161d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + w / 2, y - 420); ctx.lineTo(cx + w / 2, y - 26); ctx.moveTo(cx + w / 2, y - 26); ctx.lineTo(cx + 6, y); ctx.moveTo(cx + w / 2, y - 26); ctx.lineTo(cx + w - 6, y); ctx.stroke();
    ctx.fillStyle = '#d9a21e'; ctx.fillRect(cx + w / 2 - 8, y - 32, 16, 8);
    const c = ['#bd6a23', '#1f5486', '#9a3328'][o.id % 3];
    const g = ctx.createLinearGradient(0, y, 0, o.y2); g.addColorStop(0, mixHex(c, '#ffffff', 0.15)); g.addColorStop(1, mixHex(c, '#000000', 0.35));
    ctx.fillStyle = g; ctx.fillRect(cx + 6, y, w - 12, o.y2 - y - 4);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = cx + 10; k < cx + w - 8; k += 6) ctx.fillRect(k, y + 4, 2, o.y2 - y - 12);
    ctx.fillStyle = '#23252e'; ctx.fillRect(cx + 6, y, w - 12, 5); ctx.fillRect(cx + 6, o.y2 - 9, w - 12, 5);
    ctx.save(); ctx.translate(cx + w / 2 + 5, (y + o.y2) / 2); ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '900 16px "Big Shoulders Stencil Display", Impact, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(['RG LINES', 'OCEANIC', 'HARBOR 7'][o.id % 3], 0, 0); ctx.restore();
    const blink = Math.sin(time * 5 + o.id) > 0;                      // warning light under the load
    ctx.fillStyle = blink ? '#ffb020' : '#5a3a08'; ctx.fillRect(cx + w / 2 - 4, o.y2 - 4, 8, 4);
    if (blink) glow(ctx, cx + w / 2, o.y2, 40, '255,176,32', 0.35);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(cx + w / 2, b.top - 1, w * 0.6, 5, 0, 0, TAU); ctx.fill();
    return true;
  }
  return false;
}

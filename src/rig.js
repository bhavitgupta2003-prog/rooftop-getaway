// Procedural character animation.
// Each frame the body is rebuilt from what the character is doing (running, jumping, vaulting...).
// Feet and hands are placed with two-bone inverse kinematics, so a planted foot stays on the roof
// while the body moves over it, and hands really touch the crate, the ledge or the cable.
// Coordinates are local to the character: origin at the feet reference point, +x forward, y down.

const THIGH = 18, SHIN = 18, UPPER = 14, FORE = 13, TORSO = 24, NECK = 4, HEAD_R = 6.3, FOOT = 7, ANKLE = 2.5;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const lerp2 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

// Two-bone IK. bend +1 puts the middle joint on the forward/up side of the line from root to target.
function ik(a, t, l1, l2, bend) {
  let dx = t[0] - a[0], dy = t[1] - a[1];
  let d = Math.hypot(dx, dy);
  const max = (l1 + l2) * 0.999, min = Math.abs(l1 - l2) + 1;
  if (d > max) { dx *= max / d; dy *= max / d; d = max; }
  if (d < min) { if (d < 1e-4) { dx = 0; dy = min; } else { dx *= min / d; dy *= min / d; } d = min; }
  const ux = dx / d, uy = dy / d;
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  return [[a[0] + ux * along + uy * h * bend, a[1] + uy * along - ux * h * bend], [a[0] + dx, a[1] + dy]];
}

// ---------------------------------------------------------------- parameter poses
// A "param pose": hip placement, torso lean, ankle targets (relative to the hip), arm angles,
// optional hand plants (absolute local points). Param poses blend cleanly; IK runs once at the end.
const P = (hipH, lean, head, ank, arms, extra = {}) => ({ hipX: 0, hipH, lean, head, ank, arms, ...extra });

function lerpP(A, B, t) {
  if (t <= 0) return A;
  if (t >= 1) return B;
  const plant = [0, 1].map((i) => {
    const a = A.plant?.[i], b = B.plant?.[i];
    if (!a && !b) return null;
    const pa = a || { x: b.x, y: b.y, w: 0 }, pb = b || { x: a.x, y: a.y, w: 0 };
    return { x: lerp(pa.x, pb.x, t), y: lerp(pa.y, pb.y, t), w: lerp(pa.w, pb.w, t) };
  });
  return {
    hipX: lerp(A.hipX || 0, B.hipX || 0, t), hipH: lerp(A.hipH, B.hipH, t), lean: lerp(A.lean, B.lean, t), head: lerp(A.head, B.head, t),
    ank: [lerp2(A.ank[0], B.ank[0], t), lerp2(A.ank[1], B.ank[1], t)],
    arms: [lerp2(A.arms[0], B.arms[0], t), lerp2(A.arms[1], B.arms[1], t)],
    toe: t < 0.5 ? A.toe : B.toe, plant,
  };
}

function build(p) {
  const hip = [p.hipX || 0, -p.hipH];
  const chest = [hip[0] + TORSO * Math.sin(p.lean), hip[1] - TORSO * Math.cos(p.lean)];
  const ha = p.lean + (p.head || 0);
  const neck = [chest[0] + NECK * Math.sin(ha), chest[1] - NECK * Math.cos(ha)];
  const head = [chest[0] + (NECK + HEAD_R) * Math.sin(ha), chest[1] - (NECK + HEAD_R) * Math.cos(ha)];
  const knee = [], ankle = [], toe = [], elbow = [], hand = [];
  for (let i = 0; i < 2; i++) {
    const [k, a] = ik(hip, [hip[0] + p.ank[i][0], hip[1] + p.ank[i][1]], THIGH, SHIN, 1);
    knee.push(k); ankle.push(a);
    let fd = p.toe?.[i];
    if (!fd) { // toes point down the line of the shin, turned forward (a relaxed, pointed foot)
      const sx = (a[0] - k[0]) / SHIN, sy = (a[1] - k[1]) / SHIN, c = Math.cos(-1.2), s = Math.sin(-1.2);
      fd = [sx * c - sy * s, sx * s + sy * c];
    }
    toe.push([a[0] + fd[0] * FOOT, a[1] + fd[1] * FOOT]);
    const [th, e] = p.arms[i];
    let ht = [chest[0] + UPPER * Math.sin(th) + FORE * Math.sin(th + e), chest[1] + UPPER * Math.cos(th) + FORE * Math.cos(th + e)];
    const pl = p.plant?.[i];
    if (pl && pl.w > 0) ht = lerp2(ht, [pl.x, pl.y], clamp(pl.w, 0, 1));
    const [el, hd] = ik(chest, ht, UPPER, FORE, -1);
    elbow.push(el); hand.push(hd);
  }
  return { hip, chest, neck, head, knee, ankle, toe, elbow, hand };
}

// Forward kinematics from an angle pose (figure.js POSES), used for the scripted finale moments.
function buildFK(Pa) {
  const hip = [0, -Pa.hipY];
  const chest = [TORSO * Math.sin(Pa.lean), hip[1] - TORSO * Math.cos(Pa.lean)];
  const ha = Pa.lean + Pa.head;
  const neck = [chest[0] + NECK * Math.sin(ha), chest[1] - NECK * Math.cos(ha)];
  const head = [chest[0] + (NECK + HEAD_R) * Math.sin(ha), chest[1] - (NECK + HEAD_R) * Math.cos(ha)];
  const knee = [], ankle = [], toe = [], elbow = [], hand = [];
  for (let i = 0; i < 2; i++) {
    const [t, k] = Pa.legs[i];
    const kn = [hip[0] + THIGH * Math.sin(t), hip[1] + THIGH * Math.cos(t)];
    const an = [kn[0] + SHIN * Math.sin(t + k), kn[1] + SHIN * Math.cos(t + k)];
    const sx = Math.sin(t + k), sy = Math.cos(t + k), c = Math.cos(-1.2), sn = Math.sin(-1.2);
    knee.push(kn); ankle.push(an); toe.push([an[0] + FOOT * (sx * c - sy * sn), an[1] + FOOT * (sx * sn + sy * c)]);
    const [u, e] = Pa.arms[i];
    const el = [chest[0] + UPPER * Math.sin(u), chest[1] + UPPER * Math.cos(u)];
    elbow.push(el); hand.push([el[0] + FORE * Math.sin(u + e), el[1] + FORE * Math.cos(u + e)]);
  }
  return { hip, chest, neck, head, knee, ankle, toe, elbow, hand };
}

const KEYS = ['hip', 'chest', 'neck', 'head'];
const PAIRS = ['knee', 'ankle', 'toe', 'elbow', 'hand'];
export function cloneL(L) {
  const o = {};
  for (const k of KEYS) o[k] = [...L[k]];
  for (const k of PAIRS) o[k] = [[...L[k][0]], [...L[k][1]]];
  return o;
}
function mixL(A, B, t) {
  const o = {};
  for (const k of KEYS) o[k] = lerp2(A[k], B[k], t);
  for (const k of PAIRS) o[k] = [lerp2(A[k][0], B[k][0], t), lerp2(A[k][1], B[k][1], t)];
  return o;
}
function rotateL(L, rot, pv) {
  if (!rot) return L;
  const c = Math.cos(rot), s = Math.sin(rot);
  const R = (p) => { const x = p[0] - pv[0], y = p[1] - pv[1]; return [pv[0] + x * c - y * s, pv[1] + x * s + y * c]; };
  const o = {};
  for (const k of KEYS) o[k] = R(L[k]);
  for (const k of PAIRS) o[k] = [R(L[k][0]), R(L[k][1])];
  return o;
}

// ---------------------------------------------------------------- key poses
const AIR = {
  take: P(32, 0.32, -0.15, [[12, 18], [-17, 30]], [[2.0, 0.6], [-0.6, 0.6]]),
  rise: P(32, 0.25, -0.12, [[13, 17], [-12, 27]], [[2.4, 0.5], [1.5, 0.7]]),
  tuck: P(32, 0.2, 0, [[11, 17], [3, 21]], [[1.9, 0.7], [1.1, 0.9]]),
  prep: P(32, 0.3, 0.05, [[13, 32], [1, 33.5]], [[1.25, 0.8], [0.75, 0.9]]),
};
const TUCK = P(30, 0.55, 0.4, [[9, 12], [5, 15]], [[1.45, 1.35], [1.25, 1.45]]);
const ROLL_BALL = P(15, 1.0, 0.6, [[8, 9], [4, 12]], [[1.6, 1.25], [1.4, 1.35]]);
const ROLL_IN = P(22, 0.65, 0.1, [[10, 20], [0, 22]], [[1.3, 0.5], [1.0, 0.6]]);
const KICK = P(29, 0.75, -0.6, [[-33, -2], [3, 29]], [[1.5, 0.6], [-0.3, 0.5]]);
const BRAKE = P(27, -0.35, 0.15, [[16, 24.5], [3, 24.5]], [[1.5, 0.7], [0.7, 0.9]], { toe: [[0.92, 0.38], [0.92, 0.38]] });

const BLEND = { run: 0.12, air: 0.07, flip: 0.05, roll: 0.06, slide: 0.09, climb: 0.08, zip: 0.09, kick: 0.07, brake: 0.12, pose: 0.16 };

export class Rig {
  constructor() {
    this.phase = Math.random(); this.speed = 0; this.lastX = null; this.t = 0;
    this.hipOff = 0; this.hipV = 0; this.runLean = 0.25;
    this.mode = null; this.fromL = null; this.blendT = 1; this.blendDur = 0.1;
    this.L = null; this.x = 0; this.y = 0; this.facing = 1;
    this.steps = 0; this.stance = [false, false];   // counts footfalls, for footstep sounds
  }

  impact(v) { this.hipV += v; }   // landing: compress the legs

  update(dt, s, x, y, facing = 1) {
    this.t += dt;
    if (this.lastX == null) this.lastX = x;
    const dist = Math.min(Math.abs(x - this.lastX), 60);
    this.lastX = x;
    if (dt > 0) this.speed += (Math.min(dist / dt, 900) - this.speed) * (1 - Math.exp(-dt * 12));
    this.hipV += (-460 * this.hipOff - 30 * this.hipV) * dt;
    this.hipOff = clamp(this.hipOff + this.hipV * dt, -4, 15);

    if (s.mode !== this.mode) {
      if (this.L) { this.fromL = cloneL(this.L); this.blendT = 0; this.blendDur = BLEND[s.mode] ?? 0.1; }
      this.mode = s.mode;
    }
    let L, rot = 0, pivot = null;
    switch (s.mode) {
      case 'run': L = build(this.run(dt, s, dist)); break;
      case 'brake': L = build(BRAKE); break;
      case 'air': L = build(this.air(s)); break;
      case 'flip': {
        const p = clamp(s.p, 0, 1);
        const base = this.air(s);
        const pp = lerpP(base, TUCK, Math.pow(Math.sin(Math.PI * p), 0.5));
        L = build(pp);
        rot = TAU * (p - Math.sin(TAU * p) / TAU);           // slow-fast-slow spin
        pivot = [pp.hipX + 3, -pp.hipH - 9];                  // around the centre of mass
        break;
      }
      case 'roll': {
        const p = clamp(s.p, 0, 1);
        L = build(lerpP(ROLL_IN, ROLL_BALL, Math.pow(Math.sin(Math.PI * Math.min(1, p * 1.15)), 0.35)));
        rot = TAU * smooth(p); pivot = [2 + 8 * p, -14];
        break;
      }
      case 'slide': L = build(P(10, -0.95, 0.55, [[30, 7], [3, 9]], [[-0.5, 0.2], [1.5, 0.5]], {
        toe: [[0.95, -0.3], [1, 0]], plant: [{ x: -15, y: -1.5, w: 1 }, null] })); break;
      case 'climb': L = build(this.climb(s)); break;
      case 'zip': {
        const cy = s.cableDy, sw = Math.sin(this.t * 5);
        L = build(P(-(cy + 47), 0.05, -0.1, [[10 + 4 * sw, 31], [3 + 4 * Math.sin(this.t * 5 + 0.8), 33]], [[2.9, 0.05], [2.8, 0.1]], {
          plant: [{ x: 3, y: cy, w: 1 }, { x: -3, y: cy + 1, w: 1 }] }));
        break;
      }
      case 'kick': L = build(KICK); break;
      case 'pose': {
        L = buildFK(s.P);
        rot = s.rot ?? s.P.rot ?? 0; pivot = L.hip;
        break;
      }
      default: L = build(this.run(dt, s, dist));
    }
    if (rot) L = rotateL(L, rot, pivot);
    if (s.mode === 'pose' && this.L && this.blendT >= this.blendDur) L = mixL(this.L, L, 1 - Math.exp(-dt * 16)); // scripted poses ease
    if (this.fromL && this.blendT < this.blendDur) {
      this.blendT += dt;
      L = mixL(this.fromL, L, smooth(clamp(this.blendT / this.blendDur, 0, 1)));
    }
    this.L = L; this.x = x; this.y = y; this.facing = facing;
  }

  // Sprint gait. The cycle advances by distance travelled, so a planted foot moves back at exactly
  // the running speed: it stays put on the roof. Short ground contact, heel kick, knee drive, hip bob.
  run(dt, s, dist) {
    const v = this.speed;
    const k = clamp(v / 400, 0.2, 1.45), kk = Math.min(k, 1.1);
    const step = clamp(0.2 * v, 30, 98);
    this.phase = (this.phase + dist / (2 * step)) % 1;
    const contact = 30 + 4 * Math.min(k, 1);
    const beta = clamp(contact / (2 * step), 0.22, 0.48);
    const f = contact * 0.45;
    const bob = 0.8 + 1.8 * kk;
    let hipH = 33 - 1.2 * kk - bob * (0.5 + 0.5 * Math.cos(TAU * 2 * (this.phase - beta / 2))) - this.hipOff;
    if (s.landing) hipH -= 2;
    const ank = [], toe = [], arms = [];
    for (let i = 0; i < 2; i++) {
      const p = (this.phase + i * 0.5) % 1;
      let x, y, td = null;
      if ((p < beta) && !this.stance[i]) this.steps++;
      this.stance[i] = p < beta;
      if (p < beta) { // stance: planted
        const u = p / beta;
        x = f - contact * u;
        const heel = u > 0.6 ? ((u - 0.6) / 0.4) * 3.5 : 0;
        y = -ANKLE - heel;
        td = [Math.sqrt(Math.max(0, FOOT * FOOT - (ANKLE + heel) ** 2)) / FOOT, (ANKLE + heel) / FOOT];
      } else { // swing: heel kicks up behind, knee drives through, foot reaches forward to land
        const u = (p - beta) / (1 - beta);
        const xs = f - contact;
        x = xs + (f - xs) * Math.pow(smooth(u), 1.3) - 7 * kk * Math.sin(Math.PI * u) * (1 - u);
        y = -ANKLE - (6 + 18 * kk) * Math.sin(Math.PI * Math.pow(u, 0.7));
      }
      ank.push([x, y + hipH]);
      toe.push(td);
      const c = Math.cos(TAU * p);
      const A = 0.45 + 0.5 * kk;
      arms.push([0.25 - A * c, 1.1 + 0.55 * (0.5 - 0.5 * c)]);
    }
    let leanT = 0.1 + 0.2 * kk + (s.dash ? 0.22 : 0) + (s.landing ? 0.15 : 0);
    if (s.brake) leanT = -0.22;
    if (s.stumble) leanT = 0.75;
    this.runLean += (leanT - this.runLean) * (1 - Math.exp(-dt * 9));
    if (s.stumble) { arms[0] = [2.4, 0.5]; arms[1] = [-0.7, 0.3]; }
    return { hipX: 0, hipH, lean: this.runLean, head: -this.runLean * 0.55, ank, arms, toe };
  }

  air(s) {
    const tk = clamp(s.airT / 0.12, 0, 1);
    const q = clamp((s.vy + 350) / 700, 0, 1);
    const prep = clamp(1 - (s.tLand ?? 9) / 0.24, 0, 1);
    let p = lerpP(lerpP(AIR.take, AIR.rise, tk), AIR.tuck, q);
    if (s.kind === 'long' || s.kind === 'fall') { // keep running through the air / flail when falling
      const fast = s.kind === 'fall';
      const a = this.t * (fast ? 13 : 9);
      p = { ...p, ank: [0, 1].map((i) => [3 + 13 * Math.cos(a + i * Math.PI), 26 - 8 * Math.sin(a + i * Math.PI)]),
        arms: [0, 1].map((i) => fast ? [2.4 + 1.3 * Math.sin(this.t * 11 + i * Math.PI), 0.4] : [0.5 + 1.1 * Math.cos(a + (1 - i) * Math.PI), 1.0]) };
    }
    p = lerpP(p, AIR.prep, prep);
    if (s.obs && s.kind === 'vault') p = this.vault(p, s.obs);
    if (s.obs && s.kind === 'kong') p = this.kong(p, s.obs);
    return p;
  }

  // Speed vault: legs swing over the crate, one hand planted on top, other arm up for balance.
  vault(base, o) {
    const u = clamp((0 - (o.x0 - 42)) / ((o.x1 + 30) - (o.x0 - 42)), 0, 1);
    const w = Math.pow(Math.sin(Math.PI * u), 0.6);
    const mid = (o.x0 + o.x1) / 2;
    // hips sit just above the obstacle, legs swing through flat, straight arm pushes off the top
    const V = P(clamp(2 - o.top, -22, 8), 0.62, -0.55, [[31, 2], [27, -3]], [[0.5, 0.1], [-2.3, 0.4]], {
      plant: [{ x: mid - 3, y: o.top, w: clamp(1.4 - Math.abs(mid) / 26, 0, 1) }, null] });
    return lerpP(base, V, w);
  }

  // Kong (dive) vault: dive forward, both hands on top, knees tucked through, then reach for the landing.
  kong(base, o) {
    const u = clamp((0 - (o.x0 - 62)) / ((o.x1 + 42) - (o.x0 - 62)), 0, 1);
    const mid = (o.x0 + o.x1) / 2;
    const pl = (w) => [{ x: mid + 2, y: o.top, w }, { x: mid - 3, y: o.top, w }];
    const hh = clamp(8 - o.top, -14, 16);
    const DIVE = P(hh + 4, 1.3, -0.9, [[-24, -6], [-20, 0]], [[1.85, 0.2], [1.75, 0.25]], { plant: pl(0) });
    const PLANT = P(hh, 1.25, -0.85, [[12, 6], [8, 10]], [[1.2, 0.1], [1.1, 0.1]], { plant: pl(1) });
    const EXIT = P(32, 0.35, 0, [[13, 30], [2, 32]], [[1.9, 0.5], [1.5, 0.6]], { plant: pl(0) });
    const K = u < 0.45 ? lerpP(DIVE, PLANT, smooth(u / 0.45)) : lerpP(PLANT, EXIT, smooth((u - 0.45) / 0.55));
    const w = u < 0.22 ? smooth(u / 0.22) : u > 0.88 ? smooth((1 - u) / 0.12) : 1;
    return lerpP(base, K, w);
  }

  // Ledge climb: hands on the edge, feet scrambling up the wall, then a knee up onto the roof.
  climb(s) {
    const { wallX, ledgeY, k } = s;
    const hipX = wallX - 13, hipH = 32;
    const hip = [hipX, -hipH];
    const sc = Math.sin(k * 26);
    const wall = [[wallX - 3 - hip[0], -5 - 6 * sc - hip[1]], [wallX - 5 - hip[0], -11 + 6 * sc - hip[1]]];
    const A = P(hipH, 0.3, -0.35, wall, [[3.0, 0.1], [2.9, 0.15]], { hipX,
      plant: [{ x: wallX + 4, y: ledgeY, w: 1 }, { x: wallX + 9, y: ledgeY, w: 1 }] });
    if (k < 0.55) return A;
    const m = smooth((k - 0.55) / 0.45);
    const hx2 = wallX + 1, hip2 = [hx2, -30];
    const B = P(30, 0.55, -0.2, [[wallX + 7 - hip2[0], ledgeY - 2 - hip2[1]], [wallX - 4 - hip2[0], -2 - hip2[1]]], [[2.0, 0.6], [1.6, 0.6]], { hipX: hx2,
      plant: [{ x: wallX + 6, y: ledgeY, w: 1 - m }, { x: wallX + 10, y: ledgeY, w: 1 - m }] });
    return lerpP(A, B, m);
  }
}

// ---------------------------------------------------------------- drawing
export function drawRig(ctx, rig, camX, style) {
  if (rig.L) drawJoints(ctx, rig.L, rig.x - camX, rig.y, rig.facing, style);
}

export function drawJoints(ctx, L, x, y, facing, style) {
  if (style.outfit) return drawDressed(ctx, L, x, y, facing, style);
  return drawFlat(ctx, L, x, y, facing, style);
}

function drawFlat(ctx, L, x, y, facing, style) {
  const sc = style.scale || 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing * sc, sc);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (style.glow) { ctx.shadowColor = style.glow; ctx.shadowBlur = 9; }
  const col = style.color, far = style.back || col;
  const seg = (a, b, w, c) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
  const dot = (p, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, TAU); ctx.fill(); };
  const leg = (i, c) => { seg(L.hip, L.knee[i], 7.2, c); seg(L.knee[i], L.ankle[i], 5.6, c); seg(L.ankle[i], L.toe[i], 4.2, c); };
  const arm = (i, c) => { seg(L.chest, L.elbow[i], 5.2, c); seg(L.elbow[i], L.hand[i], 4.3, c); dot(L.hand[i], 2.7, c); };

  leg(1, far);
  arm(1, far);
  const ux0 = L.chest[0] - L.hip[0], uy0 = L.chest[1] - L.hip[1], ul = Math.hypot(ux0, uy0) || 1;
  const ux = ux0 / ul, uy = uy0 / ul;
  const back = [uy, -ux];
  if (style.scarf) {
    const t = style.time || 0;
    ctx.strokeStyle = style.scarf;
    let px = L.neck[0], py = L.neck[1];
    for (let i = 1; i <= 7; i++) {
      const nx = L.neck[0] - i * 4.4, ny = L.neck[1] + i * 1.0 + Math.sin(t * 15 - i * 0.95) * i * 0.7;
      ctx.lineWidth = 5 - i * 0.5; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
      px = nx; py = ny;
    }
  }
  if (style.bag) {
    const bx = lerp(L.hip[0], L.chest[0], 0.62) + back[0] * 7.5, by = lerp(L.hip[1], L.chest[1], 0.62) + back[1] * 7.5;
    ctx.fillStyle = '#f5c542'; ctx.beginPath(); ctx.ellipse(bx, by, 7.5, 9.5, Math.atan2(ux, -uy), 0, TAU); ctx.fill();
    ctx.fillStyle = '#b88a1d'; ctx.beginPath(); ctx.arc(bx + ux * 9, by + uy * 9, 2, 0, TAU); ctx.fill();
  }
  // torso: a tapered shape, wider at the chest
  const n = [-uy, ux];
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(L.hip[0] + n[0] * 4.3, L.hip[1] + n[1] * 4.3); ctx.lineTo(L.chest[0] + n[0] * 5.6, L.chest[1] + n[1] * 5.6);
  ctx.lineTo(L.chest[0] - n[0] * 5.6, L.chest[1] - n[1] * 5.6); ctx.lineTo(L.hip[0] - n[0] * 4.3, L.hip[1] - n[1] * 4.3);
  ctx.closePath(); ctx.fill();
  dot(L.hip, 4.3, col); dot(L.chest, 5.6, col);
  seg(L.chest, L.neck, 4.2, col);
  dot(L.head, HEAD_R, col);
  const ha = Math.atan2(L.head[0] - L.neck[0], -(L.head[1] - L.neck[1]));
  if (style.hood) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0d0a24aa'; ctx.beginPath();
    ctx.arc(L.head[0] + 2.5 * Math.cos(ha), L.head[1] + 2.5 * Math.sin(ha), 4.2, -1.3 + ha, 1.3 + ha); ctx.fill();
  }
  if (style.cap) {
    ctx.save(); ctx.translate(L.head[0], L.head[1]); ctx.rotate(ha);
    ctx.fillStyle = '#20182f'; ctx.fillRect(-8.5, -9.5, 17, 5); ctx.fillRect(0, -7.5, 13, 3); ctx.restore();
  }
  leg(0, col);
  if (style.gun) {
    const h = L.hand[0], e = L.elbow[0];
    ctx.save(); ctx.translate(h[0], h[1]); ctx.rotate(Math.atan2(h[1] - e[1], h[0] - e[0]) + (style.gun.spin || 0));
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#1b1c26'; ctx.fillRect(-2, -3.5, 17, 6); ctx.fillRect(-1, 0, 5, 9);
    ctx.fillStyle = '#8a90a8'; ctx.fillRect(-2, -3.5, 17, 1.6);
    ctx.restore();
  }
  arm(0, col);
  if (style.torch) {
    ctx.shadowBlur = 0;
    const h = L.hand[0];
    const g = ctx.createLinearGradient(h[0], h[1], h[0] + 260, h[1]);
    g.addColorStop(0, 'rgba(255,240,160,0.3)'); g.addColorStop(1, 'rgba(255,240,160,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(h[0], h[1]); ctx.lineTo(h[0] + 260, h[1] - 55); ctx.lineTo(h[0] + 260, h[1] + 55); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- dressed characters
// Real people rather than stick figures: skin, hair, clothes and shoes, tapered limbs,
// far-side limbs a shade darker. Proportions are roughly 6.5 heads tall.
export const OUTFITS = {
  runner: { skin: '#b9784f', skinFar: '#94603f', top: '#2f9fc4', topFar: '#227a99', topShade: '#1d6680', pants: '#2b2e4c', pantsFar: '#1e2036',
    shoe: '#f1eee6', shoeFar: '#c9c4b8', accent: '#e8344e', sole: '#3a3446', hood: true, rim: 'rgba(170,240,255,0.55)' },
  hunter: { skin: '#cf9a74', skinFar: '#a97a58', top: '#8e2234', topFar: '#661828', topShade: '#52121f', pants: '#1a1622', pantsFar: '#110e17',
    shoe: '#1d1a24', shoeFar: '#141119', accent: '#ff3b5c', sole: '#0b0910', coat: true, cap: '#151019', hair: '#1a1210', rim: 'rgba(255,120,140,0.5)' },
};

// Rival thieves: same build, their own hoodie colour so you can tell who is who in a race.
const hoodie = (top, topFar, topShade, rim) => ({ ...OUTFITS.runner, top, topFar, topShade, rim });
OUTFITS.p2 = hoodie('#e8892e', '#b86a20', '#8f5218', 'rgba(255,200,140,0.55)');
OUTFITS.p3 = hoodie('#3fb36c', '#2e8a53', '#236b40', 'rgba(160,255,200,0.5)');
OUTFITS.p4 = hoodie('#b45ad0', '#8d43a6', '#6d3482', 'rgba(240,170,255,0.5)');
OUTFITS.gold = { ...hoodie('#e8b923', '#b98c12', '#94700e', 'rgba(255,236,150,0.6)'), accent: '#fff3b0' }; // shop: all 9 stars
OUTFITS.bot = { ...hoodie('#5d6578', '#474e5e', '#383e4b', 'rgba(200,220,255,0.5)'), accent: '#ffd23a', shoe: '#2a2e38', shoeFar: '#1f222a' };

// Light comes from the moon/sun, up and behind the camera on the left. LIGHT is in the
// character's local space (it flips with the direction they face), set at the start of each draw.
let LIGHT = [-0.5, -0.86];

// A limb segment drawn as a rounded 3D cylinder: base colour, then a lit edge, a soft core
// and a shadowed edge across its width, so arms and legs look round instead of flat.
function capsule(ctx, a, b, ra, rb, col, shade = true) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1e-3;
  const nx = -dy / d, ny = dx / d;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(a[0] + nx * ra, a[1] + ny * ra); ctx.lineTo(b[0] + nx * rb, b[1] + ny * rb);
  ctx.lineTo(b[0] - nx * rb, b[1] - ny * rb); ctx.lineTo(a[0] - nx * ra, a[1] - ny * ra); ctx.closePath();
  ctx.moveTo(a[0] + ra, a[1]); ctx.arc(a[0], a[1], ra, 0, TAU);
  ctx.moveTo(b[0] + rb, b[1]); ctx.arc(b[0], b[1], rb, 0, TAU);
  ctx.fill();
  if (!shade) return;
  const s = nx * LIGHT[0] + ny * LIGHT[1] >= 0 ? 1 : -1; // which edge faces the light
  const r = Math.max(ra, rb), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const g = ctx.createLinearGradient(mx + nx * r * s, my + ny * r * s, mx - nx * r * s, my - ny * r * s);
  g.addColorStop(0, 'rgba(255,255,255,0.30)'); g.addColorStop(0.3, 'rgba(255,255,255,0.06)');
  g.addColorStop(0.6, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = g; ctx.fill();
}

// A sphere: radial gradient with the highlight toward the light.
function sphere(ctx, c, r, col) {
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, TAU); ctx.fill();
  const g = ctx.createRadialGradient(c[0] + LIGHT[0] * r * 0.45, c[1] + LIGHT[1] * r * 0.45, r * 0.1, c[0], c[1], r);
  g.addColorStop(0, 'rgba(255,255,255,0.32)'); g.addColorStop(0.55, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, TAU); ctx.fill();
}

function drawDressed(ctx, L, x, y, facing, style) {
  const O = OUTFITS[style.outfit], sc = style.scale || 1;
  LIGHT = [-0.5 * facing, -0.86];
  ctx.save();
  ctx.translate(x, y); ctx.scale(facing * sc, sc);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (style.glow) { ctx.shadowColor = style.glow; ctx.shadowBlur = 6; }

  const ux0 = L.chest[0] - L.hip[0], uy0 = L.chest[1] - L.hip[1], ul = Math.hypot(ux0, uy0) || 1;
  const up = [ux0 / ul, uy0 / ul];             // along the spine, hip -> chest
  const fw = [-up[1], up[0]];                   // body forward (chest side)
  const ha = Math.atan2(L.head[1] - L.neck[1], L.head[0] - L.neck[0]);
  const hu = [Math.cos(ha), Math.sin(ha)], hf = [-hu[1], hu[0]]; // head up / face forward
  const P = (p, a, b, k1, k2 = 0) => [p[0] + a[0] * k1 + (b ? b[0] * k2 : 0), p[1] + a[1] * k1 + (b ? b[1] * k2 : 0)];

  const leg = (i, far) => {
    const pants = far ? O.pantsFar : O.pants;
    capsule(ctx, L.hip, L.knee[i], 4.7, 3.7, pants);
    capsule(ctx, L.knee[i], L.ankle[i], 3.7, 2.6, pants);
    // shoe: heel behind the ankle, toe cap forward, darker sole underneath
    const a = L.ankle[i], t = L.toe[i];
    const fx = t[0] - a[0], fy = t[1] - a[1], fl = Math.hypot(fx, fy) || 1, f = [fx / fl, fy / fl];
    let n = [f[1], -f[0]];                           // the side of the foot facing the shin
    const kx = L.knee[i][0] - a[0], ky = L.knee[i][1] - a[1];
    if (n[0] * kx + n[1] * ky < 0) n = [-n[0], -n[1]];
    const heel = P(a, f, n, -3, -1.6), toe = P(t, f, n, 1.2, -1.4);
    ctx.fillStyle = far ? O.shoeFar : O.shoe;
    ctx.beginPath();
    ctx.moveTo(...P(heel, n, null, 4.2)); ctx.lineTo(...P(a, n, f, 3.4, 1.5));
    ctx.quadraticCurveTo(...P(t, n, null, 3.2), ...P(toe, n, null, 1.4));
    ctx.lineTo(...toe); ctx.lineTo(...heel); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = O.sole; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(...heel); ctx.lineTo(...toe); ctx.stroke();
    if (!far) { ctx.strokeStyle = O.accent; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(...P(heel, n, f, 2.2, 1)); ctx.lineTo(...P(a, n, f, 2, 3.5)); ctx.stroke(); }
  };
  const arm = (i, far) => {
    const sleeve = far ? O.topFar : O.top;
    capsule(ctx, L.chest, L.elbow[i], 3.5, 2.9, sleeve);
    capsule(ctx, L.elbow[i], L.hand[i], 2.9, 2.3, sleeve);
    const h = L.hand[i], e = L.elbow[i];
    const d = Math.hypot(h[0] - e[0], h[1] - e[1]) || 1;
    const hp = [h[0] + (h[0] - e[0]) / d * 1.6, h[1] + (h[1] - e[1]) / d * 1.6];
    ctx.fillStyle = far ? O.skinFar : O.skin; ctx.beginPath(); ctx.arc(hp[0], hp[1], 2.5, 0, TAU); ctx.fill();
  };

  arm(1, true);
  leg(1, true);
  // long coat tails fly back with speed
  if (O.coat) {
    const fl = style.flap ?? 0.5, wave = Math.sin((style.time || 0) * 14) * 1.5 * fl;
    const hemF = P(L.hip, up, fw, -15, 3), hemB = P(L.hip, up, fw, -13 + wave, -6 - 9 * fl);
    ctx.fillStyle = O.topFar;
    ctx.beginPath(); ctx.moveTo(...P(L.hip, fw, null, 5)); ctx.lineTo(...hemF); ctx.lineTo(...hemB); ctx.lineTo(...P(L.hip, fw, up, -6, 3)); ctx.closePath(); ctx.fill();
  }
  leg(0, false);
  if (style.bag) { // backpack full of cash
    const c = P(L.hip, up, fw, 15, -7.5);
    ctx.fillStyle = '#d8a93a'; ctx.beginPath(); ctx.ellipse(c[0], c[1], 6.5, 9, Math.atan2(up[1], up[0]) + Math.PI / 2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f5c542'; ctx.beginPath(); ctx.ellipse(c[0] - fw[0] * 1.5, c[1] - fw[1] * 1.5, 4.5, 7, Math.atan2(up[1], up[0]) + Math.PI / 2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8a6a1c'; ctx.font = 'bold 7px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('₹', c[0] - fw[0] * 1.5, c[1] - fw[1] * 1.5);
  }
  // torso: hoodie / coat, wider at the shoulders, hem below the hip
  const hemF = P(L.hip, up, fw, -3, 4.6), hemB = P(L.hip, up, fw, -3, -4.8);
  const shF = P(L.chest, up, fw, -1, 5.2), shB = P(L.chest, up, fw, 0, -5.6);
  ctx.fillStyle = O.top;
  ctx.beginPath(); ctx.moveTo(...hemB); ctx.lineTo(...hemF);
  ctx.quadraticCurveTo(...P(L.hip, up, fw, 12, 6.2), ...shF);
  ctx.quadraticCurveTo(...P(L.chest, up, null, 5), ...shB);
  ctx.quadraticCurveTo(...P(L.hip, up, fw, 12, -6.6), ...hemB); ctx.fill();
  ctx.save(); ctx.clip();  // round-body shading, back-side shading and a waistband
  {
    const mid = P(L.hip, up, null, ul * 0.5), s = fw[0] * LIGHT[0] + fw[1] * LIGHT[1] >= 0 ? 1 : -1;
    const g = ctx.createLinearGradient(...P(mid, fw, null, 7 * s), ...P(mid, fw, null, -7 * s));
    g.addColorStop(0, 'rgba(255,255,255,0.26)'); g.addColorStop(0.35, 'rgba(255,255,255,0.04)'); g.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = g; ctx.fillRect(-60, -120, 120, 140);
  }
  ctx.fillStyle = O.topShade; ctx.globalAlpha = 0.55;
  ctx.beginPath(); ctx.moveTo(...hemB); ctx.lineTo(...shB); ctx.lineTo(...P(L.chest, up, fw, 0, -1.5)); ctx.lineTo(...P(L.hip, up, fw, 0, -2)); ctx.fill();
  ctx.globalAlpha = 1;
  if (O.coat) { ctx.strokeStyle = O.topShade; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(...P(L.hip, up, fw, 0, 3.2)); ctx.lineTo(...P(L.chest, up, fw, -2, 3.8)); ctx.stroke(); }
  else { ctx.strokeStyle = O.topShade; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(...P(L.hip, up, fw, -1.5, -6)); ctx.lineTo(...P(L.hip, up, fw, -1.5, 6)); ctx.stroke(); }
  ctx.restore();
  if (style.scarf) { // bandana tail streaming behind the neck
    const t = style.time || 0;
    ctx.strokeStyle = style.scarf; ctx.lineCap = 'round';
    let px = L.neck[0], py = L.neck[1];
    for (let i = 1; i <= 5; i++) {
      const nx = L.neck[0] - i * 4, ny = L.neck[1] + i * 0.9 + Math.sin(t * 15 - i * 0.95) * i * 0.6;
      ctx.lineWidth = 3.4 - i * 0.45; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke(); px = nx; py = ny;
    }
  }
  // rim light: a thin bright edge on the side away from the camera light, like a city backlight
  ctx.strokeStyle = O.rim; ctx.lineWidth = 1.2; ctx.beginPath();
  ctx.moveTo(...hemB); ctx.quadraticCurveTo(...P(L.hip, up, fw, 12, -6.6), ...shB); ctx.stroke();
  // neck and head
  capsule(ctx, P(L.chest, up, null, -1), L.neck, 2.6, 2.3, O.skin);
  const H0 = L.head, R = HEAD_R;
  if (O.hood) {
    sphere(ctx, P(H0, hf, hu, -1.2, 0.6), R + 2, O.topFar);
    sphere(ctx, P(H0, hf, null, 1.3), R - 0.8, O.skin);
    ctx.strokeStyle = O.top; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(...P(H0, hf, hu, -1.2, 0.6), R + 1, ha - 0.2 + Math.PI, ha + 1.6 + Math.PI); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(...P(H0, hf, null, 1.3), R - 0.6, ha - 2.4, ha - 0.9); ctx.stroke();
  } else {
    sphere(ctx, H0, R, O.skin);
    ctx.fillStyle = O.hair; ctx.beginPath(); ctx.arc(H0[0], H0[1], R + 0.3, ha - Math.PI * 0.85, ha + 0.2); ctx.closePath(); ctx.fill();
  }
  // face: nose, eye (or the Hunter's tinted glasses), ear
  ctx.fillStyle = O.skin; ctx.beginPath(); ctx.arc(...P(H0, hf, hu, R - 0.2, -0.6), 1.5, 0, TAU); ctx.fill();
  if (O.cap) {
    ctx.fillStyle = '#0d0b12'; ctx.beginPath(); ctx.moveTo(...P(H0, hf, hu, 1.5, 1.8)); ctx.lineTo(...P(H0, hf, hu, R + 0.6, 1.4)); ctx.lineTo(...P(H0, hf, hu, R + 0.3, 0)); ctx.lineTo(...P(H0, hf, hu, 1.5, 0.2)); ctx.fill();
    const cc = P(H0, hu, null, 0.8);
    ctx.fillStyle = O.cap; ctx.beginPath(); ctx.arc(cc[0], cc[1], R + 0.5, ha - Math.PI / 2 - 0.1, ha + Math.PI / 2 + 0.1); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(...P(H0, hf, hu, R - 1, 2.6)); ctx.lineTo(...P(H0, hf, hu, R + 5, 1.6)); ctx.lineTo(...P(H0, hf, hu, R - 1, 1.2)); ctx.fill();
    ctx.strokeStyle = O.accent; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(...P(cc, hf, hu, -R, 0.9)); ctx.lineTo(...P(cc, hf, hu, R - 0.5, 0.9)); ctx.stroke();
  } else {
    ctx.fillStyle = '#1b1220'; ctx.beginPath(); ctx.arc(...P(H0, hf, hu, R - 2.4, 1), 0.95, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = O.skinFar; ctx.beginPath(); ctx.arc(...P(H0, hf, hu, -0.8, -0.2), 1.2, 0, TAU); ctx.fill();

  if (style.gun) {
    const h = L.hand[0], e = L.elbow[0];
    ctx.save(); ctx.translate(h[0], h[1]); ctx.rotate(Math.atan2(h[1] - e[1], h[0] - e[0]) + (style.gun.spin || 0));
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#1b1c26'; ctx.fillRect(-2, -3.5, 17, 6); ctx.fillRect(-1, 0, 5, 9);
    ctx.fillStyle = '#8a90a8'; ctx.fillRect(-2, -3.5, 17, 1.6);
    ctx.restore();
  }
  arm(0, false);
  if (style.torch) {
    ctx.shadowBlur = 0;
    const h = L.hand[0];
    ctx.fillStyle = '#2a2633'; ctx.fillRect(h[0] - 1, h[1] - 2.2, 7, 4.4);
    const g = ctx.createLinearGradient(h[0], h[1], h[0] + 260, h[1]);
    g.addColorStop(0, 'rgba(255,240,160,0.3)'); g.addColorStop(1, 'rgba(255,240,160,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(h[0] + 6, h[1]); ctx.lineTo(h[0] + 260, h[1] - 55); ctx.lineTo(h[0] + 260, h[1] + 55); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// World position of the near hand and the direction it points (for the finale's muzzle).
export function handWorld(rig) {
  const h = rig.L.hand[0], e = rig.L.elbow[0];
  const d = Math.hypot(h[0] - e[0], h[1] - e[1]) || 1;
  return { x: rig.x + rig.facing * h[0], y: rig.y + h[1], dx: rig.facing * (h[0] - e[0]) / d, dy: (h[1] - e[1]) / d };
}

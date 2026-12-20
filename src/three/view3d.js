// The original game, drawn in 3D. Nothing about how the game plays changes: src/main.js still runs
// the course, the runners, the Hunter, the AI, bots and online rooms. Each frame this module reads
// that state and mirrors it into a Three.js scene, then tells main.js where things landed on screen
// so the 2D layer on top (HUD, text, sparks, tutorial) lines up with the 3D picture.
//
// 2D world: x to the right, y down, roofs at y 300-450 (pixels).
// 3D world: same x and the same units, y up, the running lane at z = 0. Roof y 410 sits at 3D y 0.
import * as THREE from '../../vendor/three/three.module.min.js';
import { World } from './world3d.js';
import { Actor, LOOKS } from './actor3d.js';
import { OBSTACLE_TYPES } from '../../shared/validate.js';

const Y0 = 410;
const Y = (y) => Y0 - y;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// hoodie colour per seat, matching the 2D outfits in src/rig.js
const HOODIES = { runner: '#25b6d9', p2: '#e8892e', p3: '#3fb36c', p4: '#b45ad0', bot: '#5d6578', gold: '#e8b923' };
function lookFor(outfit) {
  if (outfit === 'hunter') return LOOKS.hunter;
  const top = HOODIES[outfit] || HOODIES.runner;
  return { ...LOOKS.runner, top, top2: '#' + new THREE.Color(top).multiplyScalar(0.7).getHexString(), scarf: outfit === 'runner' ? LOOKS.runner.scarf : top };
}
const DEBRIS = { bazaar: '#a8743f', glass: '#8a8f99', harbour: '#c9862f' };

export class View3D {
  constructor(canvas) {
    const phone = matchMedia('(pointer: coarse)').matches;
    this.world = new World(canvas, { low: phone });
    this.world.renderer.setScissorTest(true);
    this.theme = -1; this.course = null;
    this.actors = new Map();
    this.v = new THREE.Vector3();
    this.last = performance.now();
    this.lane = { top: 0, height: 540, W: 960 };
    this.cableMat = new THREE.MeshStandardMaterial({ color: '#d6cff0', roughness: 0.3, metalness: 0.8 });
    this.postMat = new THREE.MeshStandardMaterial({ color: '#2a2440', roughness: 0.6, metalness: 0.4 });
    this.capMat = new THREE.MeshStandardMaterial({ color: '#ffb547', emissive: '#ffb547', emissiveIntensity: 1.2 });
  }

  resize(w, h) { this.world.renderer.setSize(w, h, false); this.cssW = w; this.cssH = h; }

  // ------------------------------------------------ once per frame: course, characters, animation
  begin(G) {
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    const W = this.world, li = G.levelIdx ?? 0;
    if (li !== this.theme) { W.setTheme(li); this.theme = li; this.course = null; }
    const C = G.course;
    if (C !== this.course) {
      W.clear(); this.course = C; this.seen = new WeakSet(); this.obs = []; this.items = []; this.coins = []; this.zips = new Set(); this.heliB = null;
      for (const a of this.actors.values()) a.resetTrail();
      for (const r of G.runners || []) r._c3 = null;
    }
    if (C) this.syncCourse(G, C);
    this.syncActors(G, dt);
    const r0 = G.runners?.[G.me || 0] || G.runners?.[0];
    const focus = r0 ? this.v.set(r0.x, Y(r0.y), 0).clone() : new THREE.Vector3(G.time * 80, 0, 0);
    W.cullX = G.runners?.length ? Math.min(...G.runners.map((r) => r.x)) : focus.x;
    W.flash = Math.max(W.flash, G.bolt || 0);
    W.update(dt, focus);
    if (W.heli && this.heliB) { // the 2D helicopter's bob and lift, so the climb lines up with the ladder
      const F = G.fin, hy = this.heliB.top - 175 + Math.sin(G.time * 3) * 4 - (F ? F.lift : 0);
      W.heli.g.position.set(C.escapeX + 58, Y(hy + 26) + 50, 0);
      W.heli.g.rotation.z = F && F.lift > 0 ? -Math.min(0.15, F.lift / 1500) : 0;
    }
    this.dt = dt;
  }

  syncCourse(G, C) {
    const W = this.world;
    // track each building itself, not its index: the home-screen chase trims old buildings off the front
    for (const b of C.buildings) {
      if (this.seen.has(b)) continue;
      this.seen.add(b);
      W.addBuilding({ x0: b.x, x1: b.x + b.w, top: Y(b.top), finale: !!b.finale }, b.seed);
      for (const o of b.obs) {
        const t = OBSTACLE_TYPES[o.type] || {};
        const q = { type: o.type, x: o.x, w: o.w, roofTop: Y(b.top) };
        if (t.kind === 'slide') { q.y0 = b.top - o.y2; q.y1 = b.top - o.y1; } else q.h = o.y2 - o.y1;
        W.addObstacle(q);
        this.obs.push({ o, q, broken: false });
      }
      for (const it of b.items) if (it.type === 'loot') { const q = { x: it.x, y: Y(it.y) }; W.addLoot(q); this.items.push({ it, q }); }
      if (b.finale) this.heliB = b;
    }
    // a zip line is attached to a roof when the next roof arrives, so look back a little
    for (let i = Math.max(0, C.buildings.length - 4); i < C.buildings.length; i++) {
      const z = C.buildings[i].zip;
      if (z && !this.zips.has(z)) { this.zips.add(z); this.addZip(z); }
    }
    if (this.heliB && !W.heli && C.escapeX != null) {
      W.addHelicopter(C.escapeX + 58, 0);
      W.heli.ladder.scale.y = 0.7; W.heli.ladder.position.z = 6;
    }
    for (const e of this.obs) {
      if (e.o.broken !== e.broken) {
        e.broken = !!e.o.broken;
        if (e.q.mesh) e.q.mesh.visible = !e.broken;
        if (e.broken) W.burst(e.o.x + e.o.w / 2, e.q.roofTop + (e.q.h || 40) / 2, 0, DEBRIS[W.th.key] || '#a8743f', 9, 420, 8, 380);
      }
    }
    for (const c of this.coins) if (c.q.mesh) c.q.mesh.visible = !c.c.taken;
  }

  addZip(z) {
    const W = this.world, g = new THREE.Group();
    const post = (x, yTop, yRoof) => {
      const m = new THREE.Mesh(W.geo.unitBox, this.postMat); m.scale.set(6, yTop - yRoof + 12, 6); m.position.set(x, (yTop + yRoof) / 2 + 6, -8);
      const cap = new THREE.Mesh(W.geo.unitBox, this.capMat); cap.scale.set(9, 5, 9); cap.position.set(x, yTop + 12, -8);
      m.castShadow = true; g.add(m, cap);
    };
    post(z.x0, Y(z.y0), Y(z.topA)); post(z.x1, Y(z.y1), Y(z.topB));
    const a = new THREE.Vector3(z.x0, Y(z.y0), -4), b = new THREE.Vector3(z.x1, Y(z.y1), -4);
    const cable = new THREE.Mesh(W.geo.unitBox, this.cableMat);
    cable.scale.set(a.distanceTo(b), 2.2, 2.2); cable.position.copy(a).add(b).multiplyScalar(0.5);
    cable.rotation.z = Math.atan2(b.y - a.y, b.x - a.x); cable.castShadow = true;
    g.add(cable);
    W.dynamic.add(g);
    for (const c of z.coins) {
      const q = { x: z.x0 + (z.x1 - z.x0) * c.u, y: Y(z.y0 + (z.y1 - z.y0) * c.u + 20) };
      W.addLoot(q); this.coins.push({ c, q });
    }
  }

  actor(key, outfit) {
    let a = this.actors.get(key);
    if (!a || a.outfit !== outfit) {
      if (a) this.world.scene.remove(a.group);
      a = new Actor(lookFor(outfit)); a.outfit = outfit;
      this.world.scene.add(a.group); this.actors.set(key, a);
    }
    return a;
  }

  syncActors(G, dt) {
    const runners = G.runners || [], F = G.fin, used = new Set();
    runners.forEach((r, i) => {
      const ra = this.actor('r' + i, G.mode === 'duo' && i === 1 ? 'p2' : r.outfit || 'runner'); used.add('r' + i);
      if (r.rig.L) ra.update(r.rig.L, r.rig.x, Y(r.rig.y), dt, G.course?.speed || 300, r.rig.facing || 1);
      ra.gun.visible = !!(F && F.r === r && F.gunOut);
      if (ra.gun.visible) ra.gun.rotation.z += F.spin || 0;
      const ha = this.actor('h' + i, 'hunter'); used.add('h' + i);
      if (r.hrig.L) ha.update(r.hrig.L, r.hrig.x, Y(r.hrig.y), dt, r.hrig.speed || 0, r.hrig.facing || 1);
      if (ha.torch) ha.torch.visible = !F || F.hState === 'run';
    });
    for (const [k, a] of this.actors) if (!used.has(k)) a.visible = false;
  }

  // ------------------------------------------------ per lane (split screen has two)
  // top/height/cropTop are in the 2D canvas's units (W x H); the view is the runner's own camera.
  renderLane(G, r, { top, height, cropTop = 0, W: Wl, H: Hl, scale, camRX, atm }) {
    const W = this.world, R = W.renderer, cam = W.camera, F = G.fin;
    if (atm) W.setAtmosphere(atm);
    // who is visible in this lane
    const duo = G.mode === 'duo', blink = r.invulnT > 0 && Math.floor(G.time * 12) % 2 === 0;
    (G.runners || []).forEach((o, i) => {
      const ra = this.actors.get('r' + i), ha = this.actors.get('h' + i);
      if (ra) { ra.visible = o.alive && !(o === r && blink); ra.setOpacity(o !== r && duo ? 0.35 : 1); }
      if (ha) ha.visible = o === r && (!!F || o.alive);
    });
    for (const e of this.items) if (e.q.mesh) e.q.mesh.visible = !r.taken?.has(e.it.id);

    // camera: three-quarter view from the front, a little behind the runner, looking ahead
    const s = height / (Hl - cropTop), viewW = Wl / s, vis = viewW * 0.85;
    const vfov = 36 + (r.dashT > 0 ? 4 : 0), aspect = Wl / height;
    const dist0 = vis / (2 * Math.tan((vfov * Math.PI) / 360) * aspect);
    const c3 = r._c3 ||= { pos: new THREE.Vector3(), look: new THREE.Vector3(), ref: null, init: false, fov: vfov };
    if (r.onGround || r.climb || c3.ref == null) c3.ref = Y(r.y);
    const yRef = clamp(Y(r.y), c3.ref - 60, c3.ref + 120);
    const lead = (0.5 - Math.max(camRX / viewW, 0.3)) * vis; // keep the runner (and the Hunter behind) in shot
    let lx = r.x + lead, ly = yRef + 45, dist = dist0;
    if (F) { lx = F.camX + viewW * 0.5; ly = Y(F.b.top) + 70; }
    const z = F ? F.zoom : 1 + 0.14 * (G.cine || 0);
    if (z > 1.001) { const k = Math.min(1, (z - 1) * 4), fx = F ? F.fx : r.x + 50, fy = Y(F ? F.fy : r.y - 50); lx += (fx - lx) * k; ly += (fy - ly) * k; dist /= z; }
    const tx = lx - 0.48 * dist, ty = ly + 0.2 * dist, tz = dist;
    const dt = this.dt || 1 / 60, kx = 1 - Math.exp(-dt * 8), ky = 1 - Math.exp(-dt * 3.2);
    if (!c3.init) { c3.pos.set(tx, ty, tz); c3.look.set(lx, ly, -20); c3.init = true; }
    c3.pos.x += (tx - c3.pos.x) * kx; c3.pos.y += (ty - c3.pos.y) * ky; c3.pos.z += (tz - c3.pos.z) * ky;
    c3.look.x += (lx - c3.look.x) * kx; c3.look.y += (ly - c3.look.y) * ky; c3.look.z = -20;
    c3.fov += (vfov - c3.fov) * (1 - Math.exp(-dt * 6));
    cam.position.copy(c3.pos);
    if (G.shake > 0) { cam.position.x += (Math.random() - 0.5) * G.shake * 1.2; cam.position.y += (Math.random() - 0.5) * G.shake * 1.2; }
    cam.lookAt(c3.look);
    cam.fov = c3.fov; cam.aspect = aspect; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    // shadows follow this lane's runner
    const f = this.v.set(r.x, Y(r.y), 0);
    W.sun.position.copy(f).addScaledVector(W.sunDir, 1800); W.sun.target.position.copy(f); W.sun.target.updateMatrixWorld();
    // draw into this lane's strip of the canvas
    const k = this.cssW / Wl, vy = (Hl - top - height) * k;
    R.setViewport(0, vy, this.cssW, height * k); R.setScissor(0, vy, this.cssW, height * k);
    R.render(W.scene, cam);
    this.lane = { top, height, W: Wl };
  }

  // idle backdrop (no course yet): a slow pan over the city
  renderIdle(G, { W: Wl, H: Hl }) {
    const W = this.world, cam = W.camera, x = G.time * 80;
    cam.position.set(x - 300, 260, 900); cam.lookAt(x, 80, -400);
    cam.fov = 36; cam.aspect = Wl / Hl; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    W.renderer.setViewport(0, 0, this.cssW, this.cssH); W.renderer.setScissor(0, 0, this.cssW, this.cssH);
    W.renderer.render(W.scene, cam);
    this.lane = { top: 0, height: Hl, W: Wl };
  }

  // 2D game point -> 2D canvas point, for the layer drawn on top (in the lane last rendered)
  toScreen(x, y) {
    const v = this.v.set(x, Y(y), 0).project(this.world.camera), L = this.lane;
    return [(v.x + 1) / 2 * L.W, L.top + (1 - v.y) / 2 * L.height, v.z];
  }
  // a flat 2D transform that matches the 3D view around one point, so 2D drawings can sit in the scene
  affineAt(x, y) {
    const p0 = this.toScreen(x, y), px = this.toScreen(x + 40, y), py = this.toScreen(x, y + 40);
    const a = (px[0] - p0[0]) / 40, b = (px[1] - p0[1]) / 40, c = (py[0] - p0[0]) / 40, d = (py[1] - p0[1]) / 40;
    return [a, b, c, d, p0[0] - a * x - c * y, p0[1] - b * x - d * y];
  }
}

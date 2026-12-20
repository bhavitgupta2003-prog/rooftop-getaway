// A 3D character driven by the game's procedural skeleton (src/rig.js).
// The rig solves the pose every frame (two-bone IK for legs and arms, planted feet, vault hands,
// ledge-climb hands). This file turns those joint positions into a lit, shadow-casting 3D body:
// tapered limbs between joints, a torso, a head with a hood or cap, a backpack or coat.
// Rig coordinates: x forward, y DOWN, origin at the feet. World: x forward, y UP, z toward camera.
import * as THREE from '../../vendor/three/three.module.min.js';

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpD = new THREE.Vector3();

export const LOOKS = {
  runner: { top: '#25b6d9', top2: '#1b7f9c', pants: '#2b2e4c', shoes: '#f2f2f2', sole: '#ff4d4d', skin: '#b9784f', hair: '#1a1210', hood: true, pack: true, scarf: '#ff8a3d' },
  hunter: { top: '#8e2234', top2: '#5e1422', pants: '#1c1a24', shoes: '#16141b', sole: '#16141b', skin: '#9c6a48', hair: '#120e0c', cap: true, coat: true, visor: '#ff3b5c', torch: true },
};

function std(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.02, ...extra });
}

export class Actor {
  constructor(look) {
    this.look = look;
    this.group = new THREE.Group();
    const m = {
      top: std(look.top), top2: std(look.top2), pants: std(look.pants, { roughness: 0.9 }),
      shoes: std(look.shoes, { roughness: 0.5 }), sole: std(look.sole), skin: std(look.skin, { roughness: 0.6 }),
      hair: std(look.hair, { roughness: 0.9 }),
    };
    this.mats = m;
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1); // unit; scaled per limb
    const sph = new THREE.SphereGeometry(1, 12, 10);
    const add = (geo, mat) => { const o = new THREE.Mesh(geo, mat); o.castShadow = true; this.group.add(o); return o; };

    // limbs: [side][segment]; radius at the top and bottom of each segment (tapered)
    this.legs = [0, 1].map(() => ({
      thigh: add(new THREE.CylinderGeometry(4.6, 3.6, 1, 10), m.pants),
      shin: add(new THREE.CylinderGeometry(3.5, 2.7, 1, 10), m.pants),
      knee: add(sph, m.pants), hipJ: add(sph, m.pants),
      shoe: add(new THREE.BoxGeometry(1, 1, 1), m.shoes), sole: add(new THREE.BoxGeometry(1, 1, 1), m.sole),
    }));
    this.arms = [0, 1].map(() => ({
      upper: add(new THREE.CylinderGeometry(3.3, 2.8, 1, 10), m.top),
      fore: add(new THREE.CylinderGeometry(2.7, 2.2, 1, 10), m.top),
      sh: add(sph, m.top), el: add(sph, m.top), hand: add(sph, m.skin),
    }));
    this.torso = add(new THREE.CapsuleGeometry(1, 1, 6, 12), m.top);
    this.pelvis = add(sph, m.pants);
    this.neck = add(cyl, m.skin);
    this.head = new THREE.Group(); this.group.add(this.head);
    const skull = new THREE.Mesh(sph, m.skin); skull.scale.set(6.0, 6.6, 5.8); skull.castShadow = true; this.head.add(skull);
    const nose = new THREE.Mesh(sph, m.skin); nose.scale.set(1.4, 1.6, 1.2); nose.position.set(6.0, -0.6, 0); this.head.add(nose);
    if (look.hood) {
      const hood = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12, Math.PI * 0.3, Math.PI * 1.4), m.top);
      hood.scale.set(7.4, 7.8, 7.2); hood.rotation.y = Math.PI; hood.position.set(-0.8, 0.6, 0); hood.castShadow = true;
      this.head.add(hood);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(6.6, 1.1, 6, 18, Math.PI * 1.25), m.top2);
      rim.rotation.set(0, Math.PI / 2, Math.PI * 0.62); rim.position.set(2.6, 0.4, 0); this.head.add(rim);
    } else {
      const hair = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), m.hair);
      hair.scale.set(6.4, 6.9, 6.2); hair.rotation.z = 0.35; hair.position.set(-0.6, 0.3, 0); this.head.add(hair);
    }
    if (look.cap) {
      const capM = std('#111018');
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), capM);
      dome.scale.set(6.7, 5.2, 6.5); dome.position.set(0, 1.6, 0); dome.castShadow = true; this.head.add(dome);
      const brim = new THREE.Mesh(new THREE.BoxGeometry(6, 0.9, 9), capM); brim.position.set(6.2, 1.8, 0); this.head.add(brim);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(6.75, 6.75, 1.2, 16, 1, true), std('#ff3b5c', { emissive: '#ff3b5c', emissiveIntensity: 0.6 }));
      band.position.set(0, 2.0, 0); this.head.add(band);
    }
    if (look.visor) {
      const v = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 9.5), std('#1a0b10', { emissive: look.visor, emissiveIntensity: 1.4 }));
      v.position.set(4.9, 0.6, 0); this.head.add(v);
    } else {
      const eyeM = std('#1a1210');
      for (const z of [-2.2, 2.2]) { const e = new THREE.Mesh(sph, eyeM); e.scale.setScalar(0.75); e.position.set(5.4, 0.9, z); this.head.add(e); }
    }
    if (look.pack) {
      this.pack = new THREE.Group(); this.group.add(this.pack);
      const bag = new THREE.Mesh(new THREE.BoxGeometry(8, 15, 13), std('#d9a441', { roughness: 0.85 }));
      bag.castShadow = true; this.pack.add(bag);
      const flap = new THREE.Mesh(new THREE.BoxGeometry(8.6, 5, 13.6), std('#b07d24')); flap.position.y = 6; this.pack.add(flap);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(1.2, 15, 1.4), std('#3a2a18'));
      for (const z of [-4.5, 4.5]) { const s = strap.clone(); s.position.set(5.2, 0, z); this.pack.add(s); }
    }
    if (look.coat) {
      // long coat skirt from the waist down; it flaps open with speed
      this.coat = add(new THREE.CylinderGeometry(9.2, 12.5, 1, 14, 1, true), std(look.top, { side: THREE.DoubleSide }));
    }
    if (look.scarf) {
      // a scarf tail that trails behind with a little lag (verlet chain)
      this.scarfN = 7;
      this.scarfPts = Array.from({ length: this.scarfN }, () => new THREE.Vector3());
      this.scarfOld = Array.from({ length: this.scarfN }, () => new THREE.Vector3());
      this.scarfSeg = [];
      const sm = std(look.scarf, { roughness: 0.8 });
      for (let i = 0; i < this.scarfN - 1; i++) this.scarfSeg.push(add(new THREE.BoxGeometry(1, 1, 1), sm));
      this.scarfInit = false;
    }
    // finale pistol (hidden until the runner draws it) and the Hunter's torch beam
    this.gun = new THREE.Group();
    const gm = std('#1b1b22', { roughness: 0.4, metalness: 0.6 });
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(15, 3.6, 3), gm); barrel.position.x = 5;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(3.6, 8, 3), gm); grip.position.set(-1, -4, 0); grip.rotation.z = 0.25;
    this.gun.add(barrel, grip); this.gun.visible = false; this.group.add(this.gun);
    if (look.torch) {
      const cone = new THREE.ConeGeometry(46, 220, 20, 1, true); cone.translate(0, -110, 0);
      this.torch = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: '#fff1c2', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      this.group.add(this.torch);
    }
    this.ZL = [5.2, -5.2]; // leg z (index 0 is the near side)
    this.ZA = [10.2, -10.2];
  }

  // position a limb mesh between two world points
  seg(mesh, a, b, rScale = 1) {
    tmpD.subVectors(b, a);
    const len = tmpD.length() || 0.001;
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(UP, tmpD.multiplyScalar(1 / len));
    mesh.scale.set(rScale, len, rScale);
  }

  // L: joints from Rig (local, y down). x, y: feet reference in the world (y up).
  update(L, x, y, dt = 1 / 60, speed = 0, facing = 1) {
    if (!L) return;
    const W = (p, z, out = new THREE.Vector3()) => out.set(x + p[0] * facing, y - p[1], z);
    const hip = W(L.hip, 0), chest = W(L.chest, 0);
    for (let i = 0; i < 2; i++) {
      const g = this.legs[i], zl = this.ZL[i];
      const h = W(L.hip, zl), k = W(L.knee[i], zl), a = W(L.ankle[i], zl), t = W(L.toe[i], zl);
      this.seg(g.thigh, h, k); this.seg(g.shin, k, a);
      g.knee.position.copy(k); g.knee.scale.setScalar(3.6);
      g.hipJ.position.copy(h); g.hipJ.scale.setScalar(4.6);
      // shoe: a box from heel to toe, rotated to the foot line
      tmpA.subVectors(t, a); const fl = tmpA.length() || 1;
      const ang = Math.atan2(tmpA.y, tmpA.x);
      g.shoe.position.set(a.x + tmpA.x * 0.45, a.y + tmpA.y * 0.45 - 0.6, zl);
      g.shoe.rotation.set(0, 0, ang); g.shoe.scale.set(fl + 4.2, 4.4, 5.6);
      g.sole.position.set(a.x + tmpA.x * 0.45 + Math.sin(ang) * 2.4, a.y + tmpA.y * 0.45 - 2.6 * Math.cos(ang), zl);
      g.sole.rotation.set(0, 0, ang); g.sole.scale.set(fl + 4.6, 1.2, 5.9);
    }
    for (let i = 0; i < 2; i++) {
      const g = this.arms[i], za = this.ZA[i];
      const s = W(L.chest, za * 0.85), e = W(L.elbow[i], za), hd = W(L.hand[i], za);
      s.y -= 2.5;
      this.seg(g.upper, s, e); this.seg(g.fore, e, hd);
      g.sh.position.copy(s); g.sh.scale.setScalar(3.6);
      g.el.position.copy(e); g.el.scale.setScalar(2.8);
      g.hand.position.copy(hd); g.hand.scale.setScalar(2.6);
    }
    if (this.gun.visible || this.torch) {
      const e = W(L.elbow[0], this.ZA[0]), h = W(L.hand[0], this.ZA[0]);
      const ang = Math.atan2(h.y - e.y, h.x - e.x);
      if (this.gun.visible) { this.gun.position.copy(h); this.gun.rotation.set(0, 0, ang); }
      if (this.torch) { this.torch.position.copy(h); this.torch.rotation.set(0, 0, facing > 0 ? Math.PI / 2 - 0.28 : -Math.PI / 2 + 0.28); }
    }
    // torso: capsule from hip to chest, wide across the shoulders (z)
    tmpD.subVectors(chest, hip); const tl = tmpD.length();
    this.torso.position.addVectors(hip, chest).multiplyScalar(0.5);
    this.torso.quaternion.setFromUnitVectors(UP, tmpD.clone().normalize());
    this.torso.scale.set(7.6, Math.max(1, tl - 10), 10.4);
    this.pelvis.position.copy(hip); this.pelvis.scale.set(7.2, 6.2, 9.6);
    const nk = W(L.neck, 0), hc = W(L.head, 0);
    this.seg(this.neck, chest, nk, 2.6);
    this.head.position.copy(hc);
    this.head.rotation.set(0, 0, Math.atan2(hc.y - nk.y, hc.x - nk.x) - Math.PI / 2);
    const lean = Math.atan2(chest.y - hip.y, chest.x - hip.x) - Math.PI / 2;
    if (this.pack) {
      // on the back: behind the spine, between hip and chest
      const bx = hip.x + (chest.x - hip.x) * 0.62, by = hip.y + (chest.y - hip.y) * 0.62;
      this.pack.position.set(bx - Math.cos(lean) * 10.5, by - Math.sin(lean) * 10.5, 0);
      this.pack.rotation.set(0, 0, lean);
    }
    if (this.coat) {
      const flap = Math.min(1, speed / 420);
      const top = W([L.hip[0] + (L.chest[0] - L.hip[0]) * 0.25, L.hip[1] + (L.chest[1] - L.hip[1]) * 0.25], 0);
      const len = 26;
      // down the body (chest -> hip), swept back as the Hunter speeds up
      const dir = tmpB.subVectors(hip, chest).normalize();
      dir.x -= 0.75 * flap; dir.normalize();
      const bot = tmpA.copy(top).addScaledVector(dir, len);
      this.seg(this.coat, top, bot);
      this.coat.scale.x = 1; this.coat.scale.z = 1;
    }
    if (this.scarfPts) this.updateScarf(nk, dt, speed);
  }

  updateScarf(anchor, dt, speed) {
    const P = this.scarfPts, O = this.scarfOld, n = this.scarfN, segL = 4.2;
    if (!this.scarfInit) { for (let i = 0; i < n; i++) { P[i].set(anchor.x - i * segL, anchor.y, 2); O[i].copy(P[i]); } this.scarfInit = true; }
    const h = Math.min(dt, 1 / 30), wind = speed * 0.9 + 60;
    for (let i = 1; i < n; i++) {
      const p = P[i], o = O[i];
      const vx = (p.x - o.x), vy = (p.y - o.y), vz = (p.z - o.z);
      o.copy(p);
      p.x += vx * 0.96 - (wind * 0.04) * h * 60 * 0.08;
      p.y += vy * 0.96 - 260 * h * h + Math.sin(performance.now() / 90 + i) * 0.25;
      p.z += vz * 0.9;
    }
    P[0].set(anchor.x - 2, anchor.y - 1, 3.5);
    for (let k = 0; k < 3; k++) for (let i = 1; i < n; i++) {
      const a = P[i - 1], b = P[i];
      tmpD.subVectors(b, a); const d = tmpD.length() || 1;
      b.copy(a).addScaledVector(tmpD, segL / d);
    }
    for (let i = 0; i < n - 1; i++) {
      const s = this.scarfSeg[i];
      this.seg(s, P[i], P[i + 1]);
      const w = 3.2 - i * 0.25; s.scale.x = w; s.scale.z = 1.1;
    }
  }

  // (Re)place a teleported actor without the scarf whipping across the screen
  resetTrail() { this.scarfInit = false; }
  set visible(v) { this.group.visible = v; }
  // see-through (the other player's ghost in split screen)
  setOpacity(a) {
    if (this.opacity === a) return; this.opacity = a;
    this.group.traverse((m) => { if (!m.isMesh || m === this.torch) return; const ms = Array.isArray(m.material) ? m.material : [m.material]; for (const x of ms) { x.transparent = a < 1; x.opacity = a; x.depthWrite = a >= 1; } m.castShadow = a >= 1; });
  }
}

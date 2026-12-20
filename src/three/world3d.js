// The 3D city. Everything is real geometry lit by a sun/moon light with shadows:
// rooftops the player runs on, the street or sea far below, props on every roof,
// three layers of background towers for depth, sky, fog and weather per level.
// Textures (windows, concrete, container ribs) are drawn in code on canvases: no image files.
import * as THREE from '../../vendor/three/three.module.min.js';

export const STREET_Y = -1700;     // street / sea level (world units = the 2D game's pixels)
export const ROOF_FRONT = 60;      // roof front edge (z); the runner runs along z = 0
export const ROOF_BACK = -300;

export const THEMES = [
  { key: 'bazaar', name: 'Old City Bazaar', tag: 'Sunset over domes, water tanks and washing lines',
    sky: ['#2a1d55', '#c8587a', '#ffb06a'], fog: ['#d98a77', 1400, 7000], exposure: 1.05,
    sun: { color: '#ffc58a', intensity: 3.2, dir: [-0.55, 0.42, 0.72] }, hemi: ['#ffd2b0', '#4a2a3a', 1.25],
    walls: ['#c99263', '#b87d55', '#d8ab78', '#a86f4f', '#cf9c6c'], roof: '#8d7466', win: '#ffcf7a', lit: 0.22, arch: true,
    far: '#7a4a62', mid: '#5c3854', street: '#3a2630', sunDisc: true, kites: true },
  { key: 'glass', name: 'Glass Tower District', tag: 'Night among glass towers, helipads and neon',
    sky: ['#02060f', '#0b1a38', '#24406e'], fog: ['#0b1730', 1200, 6500], exposure: 1.15,
    sun: { color: '#9fc4ff', intensity: 1.6, dir: [0.35, 0.8, 0.5] }, hemi: ['#5a7cc0', '#0a0c18', 0.9],
    walls: ['#3a5578', '#33496a', '#2b3f5e', '#445f86'], roof: '#3a4152', win: '#bfe3ff', lit: 0.2, glass: true,
    far: '#132540', mid: '#0f1d36', street: '#0a0f1c', moon: true, stars: true, traffic: true },
  { key: 'harbour', name: 'Storm Harbour', tag: 'Rain on stacked containers above the sea',
    sky: ['#0e0b16', '#2e2338', '#5b4560'], fog: ['#2b2533', 900, 5200], exposure: 1.0,
    sun: { color: '#c9c3e0', intensity: 1.9, dir: [-0.3, 0.75, 0.6] }, hemi: ['#8a86a8', '#1a1420', 1.0],
    walls: ['#b8402e', '#2f6aa3', '#3d8a52', '#d07a2a', '#6b6f78', '#a33a5a'], roof: '#5a5d66', win: '#ffd9a0', lit: 0.12, containers: true,
    far: '#2a2236', mid: '#211a2c', street: '#10151f', rain: true, sea: true, cranes: true },
];

// ---------------------------------------------------------------- canvas textures
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

// Facade: a grayscale wall with windows (the building's colour comes from the material).
// The emissive map lights some windows.
function facadeTextures(th) {
  const W = 256, H = 256, cols = th.glass ? 6 : 4, rows = 4;
  const lit = [];
  for (let i = 0; i < cols * rows; i++) lit.push(Math.random() < th.lit);
  const draw = (emissive) => (g) => {
    g.fillStyle = emissive ? '#000' : th.glass ? '#7a8aa6' : '#d8d0c8'; g.fillRect(0, 0, W, H);
    if (!emissive) { // grime and texture
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`; g.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 6, 2 + Math.random() * 6); }
    }
    const cw = W / cols, rh = H / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const on = lit[r * cols + c];
      const x = c * cw, y = r * rh;
      if (th.glass) {
        g.fillStyle = emissive ? (on ? (Math.random() < 0.3 ? '#ffd59a' : th.win) : '#000') : (on ? '#cfe6ff' : '#34507a');
        g.fillRect(x + 2, y + 4, cw - 4, rh - 8);
        if (!emissive) { g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x + 2, y + 3, cw * 0.3, rh - 6); }
      } else {
        const ww = cw * 0.42, wh = rh * 0.5, wx = x + (cw - ww) / 2, wy = y + rh * 0.24;
        g.fillStyle = emissive ? (on ? th.win : '#000') : (on ? '#fff0c8' : '#2a2026');
        if (th.arch) { g.beginPath(); g.moveTo(wx, wy + wh); g.lineTo(wx, wy + ww / 2); g.arc(wx + ww / 2, wy + ww / 2, ww / 2, Math.PI, 0); g.lineTo(wx + ww, wy + wh); g.closePath(); g.fill(); }
        else g.fillRect(wx, wy, ww, wh);
        if (!emissive) { // sill and shutter
          g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(wx - 3, wy + wh, ww + 6, 4);
          if (th.arch && !on && Math.random() < 0.4) { g.fillStyle = 'rgba(60,110,90,0.8)'; g.fillRect(wx - 6, wy + 4, 5, wh - 4); g.fillRect(wx + ww + 1, wy + 4, 5, wh - 4); }
        }
      }
    }
    if (!emissive && !th.glass) { g.fillStyle = 'rgba(0,0,0,0.12)'; for (let r = 1; r < rows; r++) g.fillRect(0, r * rh - 2, W, 3); }
  };
  return { map: canvasTex(W, H, draw(false)), emissive: canvasTex(W, H, draw(true)) };
}

function containerTexture() {
  return canvasTex(128, 128, (g, W, H) => {
    g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 8) { const gr = g.createLinearGradient(x, 0, x + 8, 0); gr.addColorStop(0, '#9a9a9a'); gr.addColorStop(0.5, '#f2f2f2'); gr.addColorStop(1, '#a8a8a8'); g.fillStyle = gr; g.fillRect(x, 0, 8, H); }
    g.fillStyle = 'rgba(80,50,30,0.25)'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * W, Math.random() * H, 3, 8 + Math.random() * 20);
    g.fillStyle = '#7a7a7a'; g.fillRect(0, 0, W, 5); g.fillRect(0, H - 5, W, 5);
  });
}

function concreteTexture(base) {
  return canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2200; i++) { const v = Math.random(); g.fillStyle = `rgba(${v > 0.5 ? 255 : 0},${v > 0.5 ? 255 : 0},${v > 0.5 ? 255 : 0},${Math.random() * 0.06})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, i * 64); g.lineTo(W, i * 64); g.stroke(); g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, H); g.stroke(); }
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(0,0,0,0.08)'; g.beginPath(); g.ellipse(Math.random() * W, Math.random() * H, 10 + Math.random() * 30, 6 + Math.random() * 16, 0, 0, 7); g.fill(); }
  });
}

// Box with UVs in world units, so textures tile instead of stretching.
function worldBox(w, h, d, tile = 256) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const [su, sv] = nx > 0.5 ? [d, h] : ny > 0.5 ? [w, d] : [w, h];
    uv.setXY(i, uv.getX(i) * su / tile, uv.getY(i) * sv / tile);
  }
  return g;
}

function skyMaterial(c) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(c[0]) }, mid: { value: new THREE.Color(c[1]) }, bot: { value: new THREE.Color(c[2]) }, flash: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform float flash; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.08 ? mix(mid, top, smoothstep(0.08, 0.6, h)) : mix(bot, mid, smoothstep(-0.12, 0.08, h));
      c += flash * vec3(0.55, 0.55, 0.7); gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- the world
export class World {
  constructor(canvas, { low = false } = {}) {
    this.low = low;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1.25 : 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 10, 26000);
    this.hemi = new THREE.HemisphereLight('#fff', '#222', 1);
    this.sun = new THREE.DirectionalLight('#fff', 3);
    this.sun.castShadow = true;
    const S = this.sun.shadow; S.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
    Object.assign(S.camera, { left: -900, right: 900, top: 520, bottom: -520, near: 10, far: 4000 });
    S.bias = -0.0004; S.normalBias = 0.6;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.dynamic = new THREE.Group(); this.scene.add(this.dynamic); // course pieces (cleared per level)
    this.static = new THREE.Group(); this.scene.add(this.static);   // sky, background (per level)
    this.buildings = []; this.loot = []; this.debris = []; this.anims = []; this.checkpoints = [];
    this.time = 0; this.flash = 0;
    this.geo = { unitBox: new THREE.BoxGeometry(1, 1, 1), unitCyl: new THREE.CylinderGeometry(1, 1, 1, 14), unitSph: new THREE.SphereGeometry(1, 14, 10) };
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // portrait phones: widen the view so you can see what is coming
    this.camera.fov = w / h < 1 ? 58 : w / h < 1.5 ? 44 : 36;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------ per-level setup
  setTheme(i) {
    seed = 7 + i * 101;
    const th = this.th = THEMES[i];
    this.clear(true);
    this.renderer.toneMappingExposure = th.exposure;
    this.scene.fog = new THREE.Fog(th.fog[0], th.fog[1], th.fog[2]);
    this.scene.background = new THREE.Color(th.fog[0]);
    this.hemi.color.set(th.hemi[0]); this.hemi.groundColor.set(th.hemi[1]); this.hemi.intensity = th.hemi[2];
    this.sun.color.set(th.sun.color); this.sun.intensity = th.sun.intensity; this.sunBase = th.sun.intensity;
    this.sunDir = new THREE.Vector3(...th.sun.dir).normalize();
    this.skyMat = skyMaterial(th.sky);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(20000, 32, 16), this.skyMat);
    this.static.add(this.sky);
    // materials for this city
    const fac = facadeTextures(th);
    this.mats = {
      walls: th.walls.map((c) => th.containers
        ? new THREE.MeshStandardMaterial({ color: c, map: this.containerTex ||= containerTexture(), roughness: 0.6, metalness: 0.35 })
        : new THREE.MeshStandardMaterial({ color: c, map: fac.map, emissiveMap: fac.emissive, emissive: '#ffffff', emissiveIntensity: th.glass ? 0.75 : 0.55, roughness: th.glass ? 0.4 : 0.85, metalness: th.glass ? 0.15 : 0.02 })),
      roof: new THREE.MeshStandardMaterial({ color: '#ffffff', map: concreteTexture(th.roof), roughness: 0.95 }),
      trim: new THREE.MeshStandardMaterial({ color: th.glass ? '#5b6680' : '#6e5a52', roughness: 0.8 }),
      metal: new THREE.MeshStandardMaterial({ color: '#8a8f99', roughness: 0.45, metalness: 0.7 }),
      dark: new THREE.MeshStandardMaterial({ color: '#2a2a30', roughness: 0.7 }),
      wood: new THREE.MeshStandardMaterial({ color: '#a8743f', map: this.woodTex ||= canvasTex(64, 64, (g) => { g.fillStyle = '#c99a62'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#7a5530'; for (let y = 0; y < 64; y += 16) g.fillRect(0, y, 64, 2); g.fillRect(0, 0, 3, 64); g.fillRect(61, 0, 3, 64); for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(90,60,30,0.3)'; g.fillRect(Math.random() * 64, Math.random() * 64, 10, 1); } }), roughness: 0.9 }),
      gold: new THREE.MeshStandardMaterial({ color: '#f5c542', roughness: 0.35, metalness: 0.6, emissive: '#5a3c00', emissiveIntensity: 0.6 }),
      neon: (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2.2, roughness: 0.4 }),
    };
    this.buildBackground(th);
  }

  clear(all = false) {
    const kill = (grp) => { for (const o of [...grp.children]) { grp.remove(o); o.traverse?.((m) => { if (m.geometry && !Object.values(this.geo).includes(m.geometry)) m.geometry.dispose?.(); }); } };
    kill(this.dynamic);
    if (all) kill(this.static);
    this.buildings = []; this.loot = []; this.debris = []; this.anims = []; this.checkpoints = [];
    this.heli = null; if (all) this.rain = null;
  }

  // three layers of towers far behind the lane, plus the street (or the sea) below
  buildBackground(th) {
    const L = 60000;
    // heights are measured from the running roofs (y = 0): the near row sits mostly below them,
    // so the sky stays open above the rooftops
    const tall = th.glass ? 1.6 : 1;
    const layers = [
      { z: -1100, n: 220, w: [180, 420], h: [-260, 260], c: th.mid, e: 0.4 },
      { z: -2300, n: 200, w: [260, 600], h: [-100, 650 * tall], c: th.far, e: 0.3 },
      { z: -4200, n: 160, w: [400, 900], h: [100, 1500 * tall], c: th.far, e: 0.22 },
    ];
    const winTex = facadeTextures({ ...th, lit: th.lit * 1.3 });
    for (const ly of layers) {
      // one texture repeat per layer, sized for the layer's typical tower, so windows are not smeared
      const rep = [((ly.w[0] + ly.w[1]) / 2) / 480, (-STREET_Y + (ly.h[0] + ly.h[1]) / 2) / 520];
      const tex = (t) => { const c = t.clone(); c.repeat.set(...rep); c.needsUpdate = true; return c; };
      const mat = th.containers && ly.z > -2000
        ? new THREE.MeshStandardMaterial({ color: ly.c, map: tex(this.containerTex), roughness: 0.8 })
        : new THREE.MeshStandardMaterial({ color: ly.c, map: tex(winTex.map), emissiveMap: tex(winTex.emissive), emissive: '#ffffff', emissiveIntensity: ly.e * (th.glass ? 1.6 : 1), roughness: 0.9 });
      const mesh = new THREE.InstancedMesh(this.geo.unitBox, mat, ly.n);
      const m = new THREE.Matrix4();
      let x = -2000;
      for (let i = 0; i < ly.n; i++) {
        const w = ly.w[0] + rnd() * (ly.w[1] - ly.w[0]);
        const h = ly.h[0] + rnd() * (ly.h[1] - ly.h[0]) * (th.glass ? 1.4 : 1);
        x += w * (0.7 + rnd() * 0.6);
        const full = -STREET_Y + h; // from the street up to h above the running roofs
        m.compose(new THREE.Vector3(x, STREET_Y + full / 2, ly.z + (rnd() - 0.5) * 300),
          new THREE.Quaternion(), new THREE.Vector3(w, full, w * (0.6 + rnd() * 0.5)));
        mesh.setMatrixAt(i, m);
        if (x > L) break;
      }
      this.static.add(mesh);
    }
    // ground: street with lamps, or the sea
    const gmat = th.sea
      ? new THREE.MeshStandardMaterial({ color: '#1b2a3a', roughness: 0.25, metalness: 0.6 })
      : new THREE.MeshStandardMaterial({ color: th.street, roughness: 0.95 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(90000, 12000), gmat);
    ground.rotation.x = -Math.PI / 2; ground.position.set(25000, STREET_Y, -3000);
    ground.receiveShadow = true;
    this.static.add(ground);
    if (th.traffic) { // car lights streaming along the street below
      const n = 160, mesh = new THREE.InstancedMesh(this.geo.unitBox, this.mats.neon('#ffd9a0'), n);
      const red = new THREE.InstancedMesh(this.geo.unitBox, this.mats.neon('#ff3b3b'), n);
      this.traffic = { a: mesh, b: red, cars: Array.from({ length: n }, (_, i) => ({ x: rnd() * 40000 - 2000, z: -500 - rnd() * 600, v: 300 + rnd() * 400, dir: i % 2 ? 1 : -1 })) };
      this.static.add(mesh, red);
    } else this.traffic = null;
    if (th.sunDisc) {
      const sun = new THREE.Mesh(new THREE.CircleGeometry(900, 40), new THREE.MeshBasicMaterial({ color: '#ffd59a', fog: false }));
      sun.position.set(0, 600, -15000); this.sunDisc = sun; this.static.add(sun);
    } else this.sunDisc = null;
    if (th.moon) {
      const moon = new THREE.Mesh(new THREE.CircleGeometry(420, 40), new THREE.MeshBasicMaterial({ color: '#e8eeff', fog: false }));
      moon.position.set(0, 4200, -15000); this.sunDisc = moon; this.static.add(moon);
    }
    if (th.stars) {
      const pts = []; for (let i = 0; i < 900; i++) { const a = rnd() * Math.PI - Math.PI / 2, e = 0.15 + rnd() * 1.2; pts.push(Math.sin(a) * 18000, Math.sin(e) * 18000, -Math.cos(a) * Math.cos(e) * 18000); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: '#dfe8ff', size: 26, fog: false, sizeAttenuation: true, transparent: true, opacity: 0.85 }));
      this.static.add(this.stars);
    } else this.stars = null;
    if (th.cranes) for (let i = 0; i < 14; i++) this.static.add(this.crane(-600 + i * 4200 + rnd() * 1200, -1700 - rnd() * 1400));
    if (th.kites) {
      this.kites = [];
      for (let i = 0; i < 26; i++) {
        const k = new THREE.Mesh(new THREE.CircleGeometry(26, 4), new THREE.MeshStandardMaterial({ color: pick(['#ff4d6d', '#ffd23f', '#3bceac', '#ee6c4d', '#7b5cff']), side: THREE.DoubleSide, roughness: 0.8 }));
        k.position.set(i * 1600 + rnd() * 900, 500 + rnd() * 700, -700 - rnd() * 1500); k.userData.p = rnd() * 6;
        this.kites.push(k); this.static.add(k);
      }
    } else this.kites = null;
    if (th.rain) this.makeRain();
  }

  crane(x, z) {
    const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: '#c9862f', roughness: 0.7 });
    const tower = new THREE.Mesh(new THREE.BoxGeometry(70, 2600, 70), m); tower.position.set(0, STREET_Y + 1300, 0);
    const jib = new THREE.Mesh(new THREE.BoxGeometry(1700, 50, 50), m); jib.position.set(500, STREET_Y + 2550, 0);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(110, 90, 90), this.mats.dark); cab.position.set(0, STREET_Y + 2480, 0);
    const lamp = new THREE.Mesh(this.geo.unitSph, this.mats.neon('#ff3b3b')); lamp.scale.setScalar(16); lamp.position.set(1330, STREET_Y + 2590, 0);
    const cable = new THREE.Mesh(new THREE.BoxGeometry(4, 900, 4), this.mats.dark); cable.position.set(1100, STREET_Y + 2100, 0);
    g.add(tower, jib, cab, lamp, cable); g.position.set(x, 0, z);
    return g;
  }

  makeRain() {
    const n = this.low ? 900 : 1800, pos = new Float32Array(n * 6);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = { mesh: new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#b9c4e0', transparent: true, opacity: 0.45 })), n, drops: [] };
    for (let i = 0; i < n; i++) this.rain.drops.push({ x: rnd() * 3000 - 1000, y: rnd() * 1600 - 600, z: rnd() * 1400 - 900, v: 1700 + rnd() * 700 });
    this.rain.mesh.frustumCulled = false;
    this.static.add(this.rain.mesh);
  }

  // ------------------------------------------------ course pieces
  addBuilding(b, idx) {
    b.w = b.x1 - b.x0;
    const th = this.th, D = ROOF_FRONT - ROOF_BACK, H = b.top - STREET_Y;
    const grp = new THREE.Group();
    const wall = th.containers ? null : this.mats.walls[idx % this.mats.walls.length];
    if (th.containers) {
      // a stack of shipping containers: each layer a different colour
      const layerH = 130; let y = STREET_Y;
      for (let k = 0; y < b.top - 1; k++) {
        const h = Math.min(layerH, b.top - y);
        const m = this.mats.walls[(idx * 3 + k) % this.mats.walls.length];
        const box = new THREE.Mesh(worldBox(b.w, h, D, 128), [m, m, k === 0 ? m : m, m, m, m]);
        box.position.set(b.x0 + b.w / 2, y + h / 2, (ROOF_FRONT + ROOF_BACK) / 2);
        box.receiveShadow = true; box.castShadow = y + h > b.top - 200;
        grp.add(box); y += h;
      }
      const lid = new THREE.Mesh(worldBox(b.w, 4, D), this.mats.roof); lid.position.set(b.x0 + b.w / 2, b.top - 2, (ROOF_FRONT + ROOF_BACK) / 2); lid.receiveShadow = true; grp.add(lid);
    } else {
      // one texture tile = 4 storeys (about 120-140 units each, the runner is ~70 tall)
      const box = new THREE.Mesh(worldBox(b.w, H, D, th.glass ? 560 : 480), [wall, wall, this.mats.roof, wall, wall, wall]);
      box.position.set(b.x0 + b.w / 2, STREET_Y + H / 2, (ROOF_FRONT + ROOF_BACK) / 2);
      box.receiveShadow = true; box.castShadow = true;
      grp.add(box);
      // parapet ledge around the roof edge (low at the front so it never hides the runner's feet)
      const lip = (w, h, d, x, z) => { const m = new THREE.Mesh(this.geo.unitBox, this.mats.trim); m.scale.set(w, h, d); m.position.set(x, b.top + h / 2, z); m.castShadow = m.receiveShadow = true; grp.add(m); };
      lip(b.w, 5, 8, b.x0 + b.w / 2, ROOF_FRONT - 4);
      lip(b.w, 26, 10, b.x0 + b.w / 2, ROOF_BACK + 5);
      lip(10, 14, D, b.x0 + 5, (ROOF_FRONT + ROOF_BACK) / 2);
      lip(10, 14, D, b.x1 - 5, (ROOF_FRONT + ROOF_BACK) / 2);
      // a cornice band one storey down for detail
      const band = new THREE.Mesh(this.geo.unitBox, this.mats.trim); band.scale.set(b.w + 8, 8, 6); band.position.set(b.x0 + b.w / 2, b.top - 60, ROOF_FRONT + 2); grp.add(band);
    }
    if (!b.finale) this.decorateRoof(grp, b, idx);
    this.dynamic.add(grp);
    b.mesh = grp;
    this.buildings.push(b);
  }

  // props behind the running lane, so they add depth without blocking the run
  decorateRoof(grp, b, idx) {
    const th = this.th, M = this.mats;
    const n = Math.max(1, Math.floor(b.w / 380));
    for (let i = 0; i < n; i++) {
      const x = b.x0 + 120 + rnd() * (b.w - 240), z = -110 - rnd() * 150, y = b.top;
      const r = rnd();
      const o = new THREE.Group(); o.position.set(x, y, z);
      if (th.key === 'bazaar') {
        if (r < 0.4) { // black water tank on a steel stand
          const tank = new THREE.Mesh(this.geo.unitCyl, new THREE.MeshStandardMaterial({ color: '#1c1c22', roughness: 0.5 })); tank.scale.set(34, 60, 34); tank.position.y = 62;
          const stand = new THREE.Mesh(this.geo.unitBox, M.metal); stand.scale.set(60, 30, 60); stand.position.y = 15;
          o.add(tank, stand);
        } else if (r < 0.65) { // small dome (a rooftop shrine)
          const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: pick(['#e8d6b0', '#d9c38f', '#7fb3a6']), roughness: 0.6 }));
          const base = new THREE.Mesh(this.geo.unitCyl, M.trim); base.scale.set(52, 30, 52); base.position.y = 15; dome.position.y = 30;
          const spire = new THREE.Mesh(new THREE.ConeGeometry(5, 30, 8), M.gold); spire.position.y = 92;
          o.add(base, dome, spire);
        } else { // washing line with clothes
          const poleM = M.dark, w = 160;
          for (const px of [-w / 2, w / 2]) { const p = new THREE.Mesh(this.geo.unitBox, poleM); p.scale.set(4, 90, 4); p.position.set(px, 45, 0); o.add(p); }
          const line = new THREE.Mesh(this.geo.unitBox, poleM); line.scale.set(w, 1.2, 1.2); line.position.y = 86; o.add(line);
          for (let k = 0; k < 5; k++) { const c = new THREE.Mesh(this.geo.unitBox, new THREE.MeshStandardMaterial({ color: pick(['#ff4d6d', '#ffd23f', '#3bceac', '#4d7cff', '#ffffff', '#ff8a3d']), roughness: 0.9, side: THREE.DoubleSide })); c.scale.set(20 + rnd() * 10, 26 + rnd() * 16, 1.5); c.position.set(-w / 2 + 20 + k * 30, 86 - c.scale.y / 2, 0); c.userData.sway = rnd() * 6; o.add(c); this.anims.push({ o: c, kind: 'sway' }); }
        }
      } else if (th.key === 'glass') {
        if (r < 0.45) { // AC unit with a spinning fan
          const box = new THREE.Mesh(this.geo.unitBox, M.metal); box.scale.set(70, 44, 60); box.position.y = 22;
          const fan = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 3, 3), M.dark); fan.position.y = 46; this.anims.push({ o: fan, kind: 'spin' });
          o.add(box, fan);
        } else if (r < 0.7) { // antenna mast with a blinking red light
          const mast = new THREE.Mesh(this.geo.unitBox, M.metal); mast.scale.set(5, 220, 5); mast.position.y = 110;
          const lamp = new THREE.Mesh(this.geo.unitSph, M.neon('#ff2a3a')); lamp.scale.setScalar(6); lamp.position.y = 222; this.anims.push({ o: lamp, kind: 'blink' });
          o.add(mast, lamp);
        } else { // neon billboard
          const col = pick(['#ff3bd4', '#3bf0ff', '#ffd23f', '#7b5cff']);
          const board = new THREE.Mesh(this.geo.unitBox, M.neon(col)); board.scale.set(150, 60, 4); board.position.y = 120;
          const frame = new THREE.Mesh(this.geo.unitBox, M.dark); frame.scale.set(160, 70, 3); frame.position.set(0, 120, -3);
          for (const px of [-60, 60]) { const p = new THREE.Mesh(this.geo.unitBox, M.dark); p.scale.set(5, 90, 5); p.position.set(px, 45, -2); o.add(p); }
          o.add(board, frame);
        }
      } else {
        if (r < 0.5) { // barrels
          for (let k = 0; k < 3; k++) { const br = new THREE.Mesh(this.geo.unitCyl, new THREE.MeshStandardMaterial({ color: pick(['#2f6aa3', '#b8402e', '#3d8a52']), roughness: 0.5, metalness: 0.4 })); br.scale.set(14, 40, 14); br.position.set(k * 30 - 30, 20, (k % 2) * 20); br.castShadow = true; o.add(br); }
        } else { // a smaller container on top
          const m = this.mats.walls[(idx + 2) % this.mats.walls.length];
          const c = new THREE.Mesh(worldBox(180, 70, 80, 128), m); c.position.y = 35; c.castShadow = true; o.add(c);
        }
      }
      o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      grp.add(o);
    }
    // string lights over the bazaar, puddles in the harbour
    if (th.key === 'bazaar' && rnd() < 0.6) {
      const n2 = 10, x0 = b.x0 + 80, x1 = Math.min(b.x1 - 80, x0 + 500);
      for (let k = 0; k <= n2; k++) { const t = k / n2; const bulb = new THREE.Mesh(this.geo.unitSph, M.neon(pick(['#ffd27a', '#ff9a5c', '#fff1c4']))); bulb.scale.setScalar(3.2); bulb.position.set(x0 + (x1 - x0) * t, b.top + 150 - 40 * Math.sin(Math.PI * t), -60); grp.add(bulb); }
    }
  }

  // obstacles: same rules as the 2D game, a different look per city
  addObstacle(o) {
    const th = this.th, M = this.mats, g = new THREE.Group();
    if (o.type === 'crate') {
      if (th.key === 'glass') { const b = new THREE.Mesh(this.geo.unitBox, M.metal); b.scale.set(o.w, o.h, 46); b.position.y = o.h / 2; const grill = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 2, 16), M.dark); grill.rotation.z = Math.PI / 2; grill.position.set(o.w / 2 + 1, o.h / 2, 0); g.add(b, grill); }
      else if (th.key === 'harbour') { const b = new THREE.Mesh(worldBox(o.w, o.h, 48, 64), new THREE.MeshStandardMaterial({ color: '#c9862f', map: this.containerTex, roughness: 0.6, metalness: 0.3 })); b.position.y = o.h / 2; g.add(b); }
      else { const b = new THREE.Mesh(worldBox(o.w, o.h, 44, 44), M.wood); b.position.y = o.h / 2; g.add(b); }
      o.smashable = true;
    } else if (o.type === 'barrier') {
      if (th.key === 'glass') {
        const glass = new THREE.Mesh(this.geo.unitBox, new THREE.MeshStandardMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.4 })); glass.scale.set(6, o.h, 140); glass.position.y = o.h / 2;
        const rail = new THREE.Mesh(this.geo.unitBox, M.metal); rail.scale.set(o.w * 0.6, 5, 146); rail.position.y = o.h;
        const glow = new THREE.Mesh(this.geo.unitBox, M.neon('#3bf0ff')); glow.scale.set(3, 3, 140); glow.position.y = o.h - 4;
        g.add(glass, rail, glow);
      } else if (th.key === 'harbour') {
        for (const y of [o.h * 0.3, o.h * 0.7, o.h - 6]) { const p = new THREE.Mesh(this.geo.unitCyl, new THREE.MeshStandardMaterial({ color: '#d9b02a', roughness: 0.5, metalness: 0.5 })); p.scale.set(7, 150, 7); p.rotation.x = Math.PI / 2; p.position.y = y; g.add(p); }
        for (const z of [-70, 70]) { const post = new THREE.Mesh(this.geo.unitBox, M.dark); post.scale.set(10, o.h, 10); post.position.set(0, o.h / 2, z); g.add(post); }
      } else {
        const wall = new THREE.Mesh(worldBox(o.w, o.h, 130, 64), new THREE.MeshStandardMaterial({ color: '#b5654a', map: this.brickTex ||= canvasTex(64, 64, (c) => { c.fillStyle = '#9a5038'; c.fillRect(0, 0, 64, 64); c.fillStyle = '#c47a5a'; for (let y = 0; y < 64; y += 16) for (let x = (y / 16) % 2 ? -16 : 0; x < 64; x += 32) c.fillRect(x + 1, y + 1, 30, 14); }), roughness: 0.9 }));
        wall.position.y = o.h / 2; g.add(wall);
      }
    } else if (o.type === 'sign') {
      // hanging obstacle: you slide under it. Bottom edge at o.y0 above the roof.
      const h = o.y1 - o.y0;
      if (th.key === 'harbour') { // a steel girder hanging on chains
        const beam = new THREE.Mesh(this.geo.unitBox, new THREE.MeshStandardMaterial({ color: '#d9b02a', roughness: 0.5, metalness: 0.5 })); beam.scale.set(o.w, 34, 150); beam.position.y = o.y0 + 17;
        for (const z of [-60, 60]) { const ch = new THREE.Mesh(this.geo.unitBox, M.dark); ch.scale.set(3, 300, 3); ch.position.set(0, o.y0 + 34 + 150, z); g.add(ch); }
        g.add(beam); this.anims.push({ o: g, kind: 'swing' });
      } else {
        const col = th.key === 'glass' ? pick(['#ff3bd4', '#3bf0ff', '#ffd23f']) : null;
        const panel = new THREE.Mesh(this.geo.unitBox, col ? M.neon(col) : new THREE.MeshStandardMaterial({ color: pick(['#c0392b', '#1f6f8b', '#d4a017', '#7b2d6b']), roughness: 0.85, side: THREE.DoubleSide }));
        panel.scale.set(o.w, Math.min(h, 90), col ? 6 : 3); panel.position.y = o.y0 + Math.min(h, 90) / 2;
        const bar = new THREE.Mesh(this.geo.unitBox, M.dark); bar.scale.set(6, 6, 200); bar.position.y = o.y0 + Math.min(h, 90) + 4;
        for (const z of [-100, 100]) { const p = new THREE.Mesh(this.geo.unitBox, M.dark); p.scale.set(6, o.y1 + 20, 6); p.position.set(0, (o.y1 + 20) / 2, z); g.add(p); }
        // a dark trim along the bottom edge shows where you must duck
        const edge = new THREE.Mesh(this.geo.unitBox, M.dark); edge.scale.set(o.w + 2, 4, col ? 8 : 5); edge.position.y = o.y0 + 2;
        g.add(panel, bar, edge);
      }
    }
    g.position.set(o.x + o.w / 2, o.roofTop, 0);
    g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    this.dynamic.add(g);
    o.mesh = g;
  }

  addLoot(l) {
    const g = new THREE.Group();
    const bag = new THREE.Mesh(this.geo.unitSph, this.mats.gold); bag.scale.set(11, 12, 11); bag.position.y = 0;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, 6, 10), this.mats.gold); neck.position.y = 12;
    const band = new THREE.Mesh(new THREE.TorusGeometry(5.5, 1.4, 6, 14), new THREE.MeshStandardMaterial({ color: '#3ad17a', emissive: '#1a7a40', emissiveIntensity: 0.8 })); band.rotation.x = Math.PI / 2; band.position.y = 11;
    const glow = new THREE.Mesh(this.geo.unitSph, new THREE.MeshBasicMaterial({ color: '#ffd56b', transparent: true, opacity: 0.18, depthWrite: false })); glow.scale.setScalar(22);
    g.add(bag, neck, band, glow);
    g.position.set(l.x, l.y, 0);
    bag.castShadow = true;
    this.dynamic.add(g);
    l.mesh = g; this.loot.push(l);
  }

  addCheckpoint(cp) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(this.geo.unitBox, this.mats.metal); pole.scale.set(4, 120, 4); pole.position.y = 60;
    const flagM = new THREE.MeshStandardMaterial({ color: '#888', emissive: '#222', emissiveIntensity: 1, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(46, 28, 6, 1), flagM); flag.position.set(24, 104, 0);
    const lamp = new THREE.Mesh(this.geo.unitSph, flagM); lamp.scale.setScalar(5); lamp.position.y = 124;
    g.add(pole, flag, lamp);
    g.position.set(cp.x, cp.y, -40);
    pole.castShadow = true;
    this.dynamic.add(g);
    cp.mesh = g; cp.flagM = flagM; cp.flag = flag;
    this.anims.push({ o: flag, kind: 'flag' });
  }
  lightCheckpoint(cp) { cp.flagM.color.set('#3ad17a'); cp.flagM.emissive.set('#3ad17a'); cp.flagM.emissiveIntensity = 1.4; }

  addHelicopter(x, y) {
    const g = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: '#1f2a33', roughness: 0.35, metalness: 0.5 }), stripe = this.mats.neon('#ffb547');
    const cab = new THREE.Mesh(this.geo.unitSph, body); cab.scale.set(95, 52, 50);
    const glass = new THREE.Mesh(this.geo.unitSph, new THREE.MeshStandardMaterial({ color: '#7fc9ff', roughness: 0.05, metalness: 0.8, emissive: '#1a3a5a', emissiveIntensity: 0.6 })); glass.scale.set(52, 38, 44); glass.position.set(52, 8, 0);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(9, 20, 200, 10), body); tail.rotation.z = Math.PI / 2; tail.position.set(-170, 14, 0);
    const fin = new THREE.Mesh(this.geo.unitBox, body); fin.scale.set(40, 60, 6); fin.position.set(-262, 40, 0);
    const band = new THREE.Mesh(this.geo.unitBox, stripe); band.scale.set(120, 6, 101); band.position.set(-10, -6, 0);
    const mast = new THREE.Mesh(this.geo.unitCyl, this.mats.dark); mast.scale.set(6, 26, 6); mast.position.y = 62;
    const rotor = new THREE.Group(); rotor.position.y = 76;
    for (let k = 0; k < 4; k++) { const bl = new THREE.Mesh(this.geo.unitBox, this.mats.dark); bl.scale.set(330, 3, 14); bl.rotation.y = k * Math.PI / 2; bl.position.set(Math.cos(k * Math.PI / 2) * 165, 0, -Math.sin(k * Math.PI / 2) * 165); rotor.add(bl); }
    const trotor = new THREE.Group(); trotor.position.set(-262, 40, 8);
    for (let k = 0; k < 2; k++) { const bl = new THREE.Mesh(this.geo.unitBox, this.mats.dark); bl.scale.set(70, 6, 2); bl.rotation.z = k * Math.PI / 2; trotor.add(bl); }
    const skid = new THREE.Mesh(this.geo.unitBox, this.mats.metal); skid.scale.set(170, 4, 4);
    for (const z of [-34, 34]) { const s = skid.clone(); s.position.set(0, -66, z); g.add(s); }
    // rope ladder the runner grabs
    const ladder = new THREE.Group();
    for (const z of [-9, 9]) { const r = new THREE.Mesh(this.geo.unitBox, new THREE.MeshStandardMaterial({ color: '#d9c08a' })); r.scale.set(2, 200, 2); r.position.set(0, -100, z); ladder.add(r); }
    for (let k = 0; k < 10; k++) { const rung = new THREE.Mesh(this.geo.unitBox, new THREE.MeshStandardMaterial({ color: '#8a6a3a' })); rung.scale.set(3, 3, 20); rung.position.set(0, -12 - k * 20, 0); ladder.add(rung); }
    ladder.position.set(20, -50, 18);
    const beacon = new THREE.Mesh(this.geo.unitSph, this.mats.neon('#ff3b3b')); beacon.scale.setScalar(6); beacon.position.set(0, -52, 0);
    g.add(cab, glass, tail, fin, band, mast, rotor, trotor, ladder, beacon);
    g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    const light = new THREE.SpotLight('#fff3d0', 6, 1400, 0.5, 0.6, 1); light.position.set(40, -40, 0); light.target.position.set(80, -600, 0); g.add(light, light.target);
    g.position.set(x, y, 0);
    this.dynamic.add(g);
    this.heli = { g, rotor, trotor, ladder, beacon, x, y, baseY: y, lift: 0 };
    return this.heli;
  }

  // debris: crate pieces, dust puffs
  burst(x, y, z, color, n = 10, speed = 300, size = 6, up = 300) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.geo.unitBox, mat);
      const s = size * (0.5 + Math.random());
      m.scale.set(s, s * (0.4 + Math.random() * 0.8), s);
      m.position.set(x, y, z);
      m.castShadow = true;
      this.dynamic.add(m);
      this.debris.push({ m, vx: (Math.random() - 0.3) * speed, vy: up * (0.4 + Math.random()), vz: (Math.random() - 0.5) * speed, life: 1.2 + Math.random() * 0.6, spin: (Math.random() - 0.5) * 14 });
    }
  }
  dust(x, y, n = 6) { this.burst(x, y + 2, 0, '#bdb2a4', n, 160, 3.5, 120); }

  // ------------------------------------------------ per-frame
  update(dt, focus) {
    this.time += dt;
    const t = this.time;
    for (const a of this.anims) {
      if (a.kind === 'spin') a.o.rotation.y += dt * 9;
      else if (a.kind === 'blink') a.o.visible = (t * 1.3 + a.o.id * 0.37) % 1 < 0.5;
      else if (a.kind === 'sway') a.o.rotation.x = Math.sin(t * 2.4 + a.o.userData.sway) * 0.25;
      else if (a.kind === 'swing') a.o.rotation.x = Math.sin(t * 1.6 + a.o.id) * 0.05;
      else if (a.kind === 'flag') { const p = a.o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) + 23; p.setZ(i, Math.sin(t * 8 - x * 0.12) * x * 0.08); } p.needsUpdate = true; }
    }
    for (const l of this.loot) if (l.mesh && !l.taken) { l.mesh.rotation.y = t * 2.2 + l.x; l.mesh.position.y = l.y + Math.sin(t * 3 + l.x) * 3; }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.vy -= 1800 * dt; d.m.position.x += d.vx * dt; d.m.position.y += d.vy * dt; d.m.position.z += d.vz * dt;
      d.m.rotation.x += d.spin * dt; d.m.rotation.z += d.spin * 0.7 * dt;
      d.life -= dt;
      if (d.life <= 0) { this.dynamic.remove(d.m); this.debris.splice(i, 1); }
    }
    if (this.heli) {
      const h = this.heli;
      h.rotor.rotation.y += dt * 26; h.trotor.rotation.z += dt * 40;
      h.g.position.y = h.baseY + Math.sin(t * 1.7) * 8 + h.lift;
      h.g.position.x = h.x + h.lift * 1.6;
      h.g.rotation.z = Math.sin(t * 1.3) * 0.03 - Math.min(0.2, h.lift / 1500);
      h.ladder.rotation.x = Math.sin(t * 2.1) * 0.06;
      h.beacon.visible = (t % 1) < 0.5;
    }
    if (this.kites) for (const k of this.kites) { k.rotation.z = Math.PI / 4 + Math.sin(t * 1.5 + k.userData.p) * 0.3; k.position.y += Math.sin(t * 0.8 + k.userData.p) * 0.4; }
    if (this.traffic) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(26, 4, 5), v = new THREE.Vector3();
      this.traffic.cars.forEach((c, i) => {
        c.x += c.v * c.dir * dt;
        if (c.x > focus.x + 9000) c.x -= 14000; if (c.x < focus.x - 5000) c.x += 14000;
        v.set(c.x, STREET_Y + 6, c.z + (c.dir > 0 ? 0 : 40)); m.compose(v, q, s1);
        (c.dir > 0 ? this.traffic.b : this.traffic.a).setMatrixAt(i, m);
        v.y = -99999; m.compose(v, q, s1); (c.dir > 0 ? this.traffic.a : this.traffic.b).setMatrixAt(i, m);
      });
      this.traffic.a.instanceMatrix.needsUpdate = this.traffic.b.instanceMatrix.needsUpdate = true;
    }
    if (this.rain) {
      const p = this.rain.mesh.geometry.attributes.position.array, cx = this.camera.position.x;
      this.rain.drops.forEach((d, i) => {
        d.y -= d.v * dt; d.x -= d.v * 0.18 * dt;
        if (d.y < focus.y - 700) { d.y = focus.y + 900 + Math.random() * 200; d.x = cx - 900 + Math.random() * 2600; }
        if (d.x < cx - 1100) d.x += 2600;
        const k = i * 6; p[k] = d.x; p[k + 1] = d.y; p[k + 2] = d.z; p[k + 3] = d.x + 7; p[k + 4] = d.y + 38; p[k + 5] = d.z;
      });
      this.rain.mesh.geometry.attributes.position.needsUpdate = true;
    }
    // lightning flash fades out
    this.flash = Math.max(0, this.flash - dt * 2.5);
    if (this.skyMat) this.skyMat.uniforms.flash.value = this.flash;
    this.sun.intensity = (this.sunBase || 1) + this.flash * 6;
    // the sun follows the player so shadows stay sharp around them
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 1800);
    this.sun.target.position.copy(focus);
    if (this.sky) this.sky.position.set(this.camera.position.x, 0, this.camera.position.z);
    if (this.sunDisc) this.sunDisc.position.x = this.camera.position.x - 3000;
    if (this.stars) this.stars.position.x = this.camera.position.x;
    // drop pieces far behind the player
    const cx = this.cullX ?? focus.x;
    for (const b of this.buildings) if (b.mesh && b.x1 < cx - 2600) { this.dynamic.remove(b.mesh); b.mesh = null; }
  }

  // follow the 2D game's dusk-to-sunrise sky (atmosphere() in src/world.js): sky colours, light and rain
  setAtmosphere(atm) {
    if (!this.skyMat || !atm) return;
    const U = this.skyMat.uniforms, th = this.th;
    U.top.value.set(atm.sky[0]); U.mid.value.set(atm.sky[1]); U.bot.value.set(atm.sky[2]);
    const fog = this.fogC ||= new THREE.Color(), hz = this.hzC ||= new THREE.Color(), mid = this.midC ||= new THREE.Color();
    fog.set(atm.sky[2]).lerp(hz.set(`rgb(${atm.hz})`), 0.25).lerp(mid.set(atm.sky[1]), 0.35);
    this.scene.fog.color.copy(fog); this.scene.background.copy(fog);
    const day = atm.sun, night = 1 - day;
    this.sunBase = th.sun.intensity * (th.glass ? 1.3 : (0.9 + 0.4 * day) * (1 - 0.2 * atm.rain));
    this.sun.color.set(day > 0.5 ? '#ffd7a8' : th.sun.color);
    this.hemi.intensity = th.hemi[2] * (th.glass ? 0.8 : (1.05 + 0.3 * day) * (1 - 0.1 * atm.rain));
    for (const m of this.mats.walls) if (m.emissiveMap) m.emissiveIntensity = (th.glass ? 0.75 : 0.55) * (0.35 + 0.65 * night);
    if (this.stars) this.stars.visible = atm.stars > 0.2;
    if (this.sunDisc) this.sunDisc.visible = th.moon ? atm.moon > 0.3 : day > 0.2;
    if (atm.rain > 0.15 && !this.rain) this.makeRain();
    if (this.rain) { this.rain.mesh.visible = atm.rain > 0.05; this.rain.mesh.material.opacity = 0.5 * Math.max(atm.rain, th.rain ? 0.6 : 0); }
  }

  render() { this.renderer.render(this.scene, this.camera); }
}

// RAG data set 3: personal missions. Each mission is a template tagged with the weakness it trains.
// The AI (api/missions.js) retrieves the templates that match the player's weak spots, then picks
// three and sets each target ({n}) and stage. The game measures progress with progressOf() below,
// so a mission can only ever ask for something the game really tracks.
//
// Situation tags (from the player's profile, see profileSituations):
//   hits-sign, hits-crate, hits-barrier, falls-gap, jumps-early, jumps-late, caught,
//   misses-loot, low-score, clean-run, start (no solo runs yet)
//
// A "run" is one solo attempt at one stage. Every mission is completed inside a single run.

export const MISSIONS = [
  { id: 'm01', tags: ['hits-sign'], min: 3, max: 8, reward: 30, text: 'Slide under {n} signs in one run without hitting one' },
  { id: 'm02', tags: ['hits-crate', 'hits-barrier', 'jumps-early', 'jumps-late'], min: 4, max: 12, reward: 30, text: 'Jump {n} crates or barriers in one run without a hit' },
  { id: 'm03', tags: ['falls-gap', 'jumps-early'], min: 1, max: 1, reward: 40, stage: true, binary: true, text: 'Escape stage {stage} without falling once' },
  { id: 'm04', tags: ['misses-loot', 'low-score'], min: 6, max: 18, reward: 25, text: 'Grab {n} cash bags in one run' },
  { id: 'm05', tags: ['jumps-early', 'jumps-late', 'clean-run'], min: 2, max: 6, reward: 35, text: 'Land {n} perfect jumps in one run' },
  { id: 'm06', tags: ['clean-run', 'start', 'low-score'], min: 2, max: 6, reward: 25, text: 'Do {n} flips in one run' },
  { id: 'm07', tags: ['caught'], min: 1, max: 1, reward: 50, stage: true, binary: true, text: 'Escape stage {stage} without losing a life' },
  { id: 'm08', tags: ['clean-run'], min: 30, max: 60, reward: 40, stage: true, binary: true, text: 'Escape stage {stage} in under {n} seconds' },
  { id: 'm09', tags: ['clean-run', 'start', 'low-score'], min: 2, max: 5, reward: 30, text: 'Reach a ×{n} combo' },
  { id: 'm10', tags: ['hits-crate', 'hits-barrier'], min: 2, max: 5, reward: 30, text: 'Smash {n} boxes with a dash' },
  { id: 'm11', tags: ['start', 'caught'], min: 1, max: 1, reward: 30, stage: true, binary: true, text: 'Escape stage {stage}' },
  { id: 'm12', tags: ['hits-crate', 'hits-barrier', 'hits-sign', 'clean-run'], min: 5, max: 15, reward: 30, text: 'Clear {n} obstacles in a row' },
];

export const missionById = (id) => MISSIONS.find((m) => m.id === id) || null;

// What the player did in one run, measured against a mission. `run` is filled in by the game.
// run: { stage, escaped, time, livesLost, falls, hits:{crate,barrier,sign,gap}, clearedSlide, clearedJump,
//        loot, perfects, tricks, comboBest, smashes, bestStreak }
export function progressOf(m, n, stage, run) {
  const t = missionById(m);
  if (!t || !run) return 0;
  if (t.stage && run.stage !== stage) return 0;
  switch (t.id) {
    case 'm01': return run.hits.sign ? 0 : run.clearedSlide;
    case 'm02': return run.hits.crate || run.hits.barrier ? 0 : run.clearedJump;
    case 'm03': return run.escaped && run.falls === 0 ? 1 : 0;
    case 'm04': return run.loot;
    case 'm05': return run.perfects;
    case 'm06': return run.tricks;
    case 'm07': return run.escaped && run.livesLost === 0 ? 1 : 0;
    case 'm08': return run.escaped && run.time < n ? n : 0; // done or not: shown as 0 or full
    case 'm09': return run.comboBest;
    case 'm10': return run.smashes;
    case 'm11': return run.escaped ? 1 : 0;
    case 'm12': return run.bestStreak;
    default: return 0;
  }
}

export function missionText(id, n, stage) {
  const t = missionById(id);
  return t ? t.text.replace('{n}', String(n)).replace('{stage}', String(stage)) : '';
}

// The player's lifetime profile (kept in the browser) turned into situation tags, strongest first.
// profile: { runs, escapes, hits:{...}, falls, leadSum, leadN, jumps, loot, lootMissed, catches, recent:[{hits, escaped, falls, loot, time, stage}] }
export function profileSituations(p) {
  if (!p || !p.runs) return ['start'];
  const recent = (p.recent || []).slice(-3);
  const sum = (k) => recent.reduce((a, r) => a + (r.hits?.[k] || 0), 0);
  const tagged = [
    ['hits-sign', sum('sign')],
    ['hits-crate', sum('crate')],
    ['hits-barrier', sum('barrier')],
    ['falls-gap', recent.reduce((a, r) => a + (r.falls || 0), 0) * 2],
    ['caught', recent.filter((r) => !r.escaped).length * 2],
    ['misses-loot', p.lootMissed > p.loot * 0.6 ? 2 : 0],
  ].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const lead = p.leadN >= 5 ? p.leadSum / p.leadN : null;
  if (lead != null && lead > 190) tagged.push('jumps-early');
  if (lead != null && lead < 80) tagged.push('jumps-late');
  const clean = recent.length && recent.every((r) => r.escaped && !Object.values(r.hits || {}).some(Boolean));
  if (!tagged.length || clean) tagged.push('clean-run');
  return tagged;
}

// Retrieval: templates matching more (and stronger) situations rank first. Skips recent missions.
export function retrieveMissions(situations, { k = 6, exclude = [] } = {}) {
  return MISSIONS
    .filter((m) => !exclude.includes(m.id))
    .map((m, i) => ({ m, score: m.tags.reduce((a, g) => a + (situations.includes(g) ? 3 - Math.min(2, situations.indexOf(g)) : 0), 0) - i / 100 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.m);
}

// What a fair stretch target is: a bit above what the player managed recently, inside the template's range.
export function fairTarget(id, p, stage = 1) {
  const t = missionById(id);
  if (!t) return 1;
  if (t.min === t.max) return t.min;
  const recent = (p?.recent || []).slice(-3);
  const best = (f) => recent.reduce((a, r) => Math.max(a, f(r) || 0), 0);
  const did = {
    m01: best((r) => r.clearedSlide), m02: best((r) => r.clearedJump), m04: best((r) => r.loot), m05: best((r) => r.perfects),
    m06: best((r) => r.tricks), m09: best((r) => r.comboBest), m10: best((r) => r.smashes), m12: best((r) => r.bestStreak),
  }[id];
  if (id === 'm08') { // a few seconds faster than your best escape on that stage
    const times = recent.concat(p?.recent || []).filter((r) => r.escaped && r.stage === stage).map((r) => r.time);
    return times.length ? Math.max(t.min, Math.min(t.max, Math.round(Math.min(...times) - 3))) : t.max;
  }
  return Math.max(t.min, Math.min(t.max, Math.round((did || 0) * 1.25 + 1)));
}

// Rule-based pick (the fallback, and what runs without an API key): the three best-matching
// templates, each with a fair target and a plain reason.
export function ruleMissions(p, { unlocked = 0, exclude = [] } = {}) {
  const sit = profileSituations(p);
  const pool = retrieveMissions(sit, { k: 6, exclude });
  const recent = (p?.recent || []).slice(-3), sum = (f) => recent.reduce((a, r) => a + (f(r) || 0), 0);
  const times = (k) => (k === 1 ? 'once' : `${k} times`);
  const runs = recent.length === 1 ? 'your last run' : `your last ${recent.length} runs`;
  const why = {
    'hits-sign': `You hit ${sum((r) => r.hits?.sign)} signs in ${runs}`, 'hits-crate': `You hit ${sum((r) => r.hits?.crate)} crates in ${runs}`,
    'hits-barrier': `You hit ${sum((r) => r.hits?.barrier)} barriers in ${runs}`, 'falls-gap': `You fell ${times(sum((r) => r.falls))} in ${runs}`,
    caught: `The Hunter caught you in ${recent.filter((r) => !r.escaped).length} of ${runs}`, 'misses-loot': 'You leave a lot of cash behind',
    'jumps-early': 'You tend to jump early', 'jumps-late': 'You tend to jump late', 'clean-run': 'You are running clean: time for a stretch', start: 'A first set to get you going',
  };
  // one mission per weakness first (strongest first), then fill from the best matches
  const picked = [];
  for (const g of sit) {
    const free = (x) => !picked.includes(x);
    const m = pool.find((x) => x.tags[0] === g && free(x)) || pool.find((x) => x.tags.includes(g) && free(x));
    if (m && picked.length < 3) picked.push(m);
  }
  for (const m of pool) if (picked.length < 3 && !picked.includes(m)) picked.push(m);
  return picked.map((m) => {
    const tag = sit.find((g) => m.tags.includes(g));
    const stage = m.stage ? Math.min(unlocked, 2) + 1 : null;
    return { id: m.id, n: fairTarget(m.id, p, stage || 1), stage, why: (tag && why[tag]) || 'Something new to practise' };
  });
}

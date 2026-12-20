// The shop: what the cash you collect can buy. Shared by the game (src/main.js) and the AI advice
// endpoint (api/shop.js), which retrieves from this catalog (RAG data set 4) before the model picks.
//
// Upgrades are permanent and work in solo runs only, so races against bots and friends stay fair.
// Each upgrade's `tags` are the weakness tags (shared/missions.js profileSituations) it helps with.

export const SHOP = [
  { id: 'battery', kind: 'upgrade', icon: '⚡', name: 'Dash battery', costs: [60, 120],
    desc: ['Hold 4 dash charges', 'Hold 5 dash charges'], tags: ['caught', 'hits-crate', 'clean-run'] },
  { id: 'quick', kind: 'upgrade', icon: '🔋', name: 'Quick charge', costs: [40, 80, 150],
    desc: ['Dash refills in 4.2 s', 'Dash refills in 3.5 s', 'Dash refills in 3 s'], tags: ['caught', 'clean-run'] },
  { id: 'magnet', kind: 'upgrade', icon: '🧲', name: 'Cash magnet', costs: [50, 100, 180],
    desc: ['Grab cash from further away', 'Grab cash from much further away', 'Pull in high cash without jumping'], tags: ['misses-loot', 'jumps-early', 'jumps-late'] },
  { id: 'shield', kind: 'upgrade', icon: '🛡️', name: 'Second chance', costs: [90],
    desc: ['Your first slip each run costs no life'], tags: ['hits-crate', 'hits-barrier', 'hits-sign', 'falls-gap', 'caught'] },
  { id: 'life', kind: 'item', icon: '❤️', name: 'Extra life', costs: [40], max: 3,
    desc: ['Start your next run with 4 lives'], tags: ['caught', 'falls-gap', 'hits-sign', 'hits-barrier'] },
];

export const OUTFITS = [
  { id: 'runner', name: 'Blue hoodie', color: '#25b6d9', cost: 0 },
  { id: 'p2', name: 'Orange hoodie', color: '#e8892e', cost: 30 },
  { id: 'p3', name: 'Green hoodie', color: '#3fb36c', cost: 30 },
  { id: 'p4', name: 'Purple hoodie', color: '#b45ad0', cost: 30 },
  { id: 'gold', name: 'Gold legend', color: '#e8b923', cost: 0, stars: 9 },
];

export const itemById = (id) => SHOP.find((s) => s.id === id);

// What each upgrade level does in a run.
export function perksFrom(upg = {}) {
  const lv = (id) => Math.max(0, Math.min(itemById(id).costs.length, upg[id] || 0));
  return {
    maxCharges: 3 + lv('battery'),
    refill: [5, 4.2, 3.5, 3][lv('quick')],
    magnet: [0, 45, 90, 140][lv('magnet')],      // extra pickup reach in pixels
    magnetUp: [0, 30, 60, 110][lv('magnet')],    // extra reach upwards (level 3 grabs high cash from the roof)
    shield: lv('shield'),
  };
}

// "Gear" tells the Hunter's AI how strong the player's upgrades are (0 to 9).
export const gearOf = (upg = {}) => SHOP.filter((s) => s.kind === 'upgrade').reduce((a, s) => a + Math.min(s.costs.length, upg[s.id] || 0), 0);

// Price of the next level, or null when the upgrade is maxed (or the item stack is full).
export function nextCost(id, owned = {}) {
  const it = itemById(id);
  if (!it) return null;
  if (it.kind === 'item') return (owned.lives || 0) >= it.max ? null : it.costs[0];
  const lv = owned.upg?.[id] || 0;
  return lv >= it.costs.length ? null : it.costs[lv];
}

// Retrieval for the AI advice: things you can still buy, ranked by how well they match your weak spots.
export function retrieveShop(situations, owned = {}, k = 3) {
  return SHOP
    .filter((s) => nextCost(s.id, owned) != null)
    .map((s, i) => ({ s, score: s.tags.reduce((a, g) => a + (situations.includes(g) ? 3 - Math.min(2, situations.indexOf(g)) : 0), 0) - i / 100 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ s }) => s);
}

// Rule-based advice (no AI, or the AI's reply failed the checks): best match you can afford, else the best match.
export function ruleAdvice(situations, owned = {}, cash = 0) {
  const pool = retrieveShop(situations, owned, 3);
  if (!pool.length) return null;
  const pick = pool.find((s) => nextCost(s.id, owned) <= cash) || pool[0];
  const reasons = {
    'misses-loot': 'You leave cash behind on most runs.', caught: 'The Hunter has caught you recently.',
    'falls-gap': 'You have fallen into gaps lately.', 'hits-crate': 'Crates keep tripping you up.',
    'hits-barrier': 'Barriers keep stopping you.', 'hits-sign': 'Neon signs keep catching you.',
    'clean-run': 'You run clean, so go faster.', start: 'A good first buy.',
  };
  const why = reasons[situations.find((g) => pick.tags.includes(g)) || situations[0]] || 'A good next buy.';
  return { id: pick.id, why };
}

// POST /api/shop — the Hunter's advice in the shop: which one thing to buy next, and why.
//  1. Input:      the game posts the player's profile (last few solo runs), what they own and their cash.
//  2. Processing: turn the profile into weakness tags (situations), strongest first (shared/missions.js).
//  3. Context:    retrieve the shop items that help with those weaknesses and can still be bought
//                 (RAG data set 4: shared/shop.js).
//  4. AI:         the model (Gemini via OpenRouter, or Claude; shared/ai-connection.js) picks one item and
//                 writes one short factual reason. JSON only (structured output).
//  5. Validate:   the ID must be one of the retrieved items; the reason short and clean.
//  5a.            Falls back to the rule-based pick if there is no key, an error, a bad reply, or no reply in 5 s.

import { aiConnection, aiKey, askAI, modelName } from '../shared/ai-connection.js';
import { profileSituations } from '../shared/missions.js';
import { SHOP, retrieveShop, ruleAdvice, nextCost } from '../shared/shop.js';

const AI_TIMEOUT_MS = 5000;
const MAX_WHY = 80;
const BLOCKED = /\b(kill|die|dead|blood|stupid|idiot|hate|damn|hell|shit|fuck|bitch|ass)\b/i;
const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- 1. input
function sanitize(body) {
  const p = body?.profile || {};
  const hitsOf = (h) => ({ crate: n(h?.crate), barrier: n(h?.barrier), sign: n(h?.sign), gap: n(h?.gap) });
  const run = (r) => ({ stage: clamp(Math.round(n(r?.stage, 1)), 1, 3), escaped: !!r?.escaped, livesLost: clamp(n(r?.livesLost), 0, 4), falls: clamp(n(r?.falls), 0, 9), hits: hitsOf(r?.hits), loot: n(r?.loot) });
  const upg = {};
  for (const s of SHOP) if (s.kind === 'upgrade') upg[s.id] = clamp(Math.round(n(body?.owned?.upg?.[s.id])), 0, s.costs.length);
  return {
    cash: clamp(Math.round(n(body?.cash)), 0, 1e6),
    owned: { upg, lives: clamp(Math.round(n(body?.owned?.lives)), 0, 3) },
    profile: { runs: n(p.runs), escapes: n(p.escapes), loot: n(p.loot), lootMissed: n(p.lootMissed), leadSum: n(p.leadSum), leadN: n(p.leadN), recent: (Array.isArray(p.recent) ? p.recent : []).slice(-5).map(run) },
  };
}

// ---------------------------------------------------------------- 4. prompt
function buildPrompt(input, situations, pool) {
  const system = `You advise a player of the mobile runner "Rooftop Getaway" on what to buy in the shop with the cash they collected.
The player runs across rooftops, jumps crates, barriers and gaps, slides under signs, dashes, grabs cash bags and escapes to a helicopter
while the Hunter chases them.

Pick exactly ONE item from the list you are given: the one that best fixes the player's weakest spot.
Prefer something they can afford now if it is a good fit. Never pick an item that is not on the list.
why: one short reason in second person that links THIS item to the player's problem it fixes, using their numbers,
e.g. for a cash magnet "You missed 9 cash bags; it pulls them in", for an extra life "You were caught in 2 of your last 3 runs".
The reason must be about what the chosen item does (see "Helps with"), never about a different problem.
Max ${MAX_WHY} characters. No jokes, no taunts.

Reply with ONLY JSON: {"id":"magnet","why":"..."}`;
  const user = `PLAYER: ${JSON.stringify({ cash: input.cash, runs: input.profile.runs, escapes: input.profile.escapes, cashGrabbed: input.profile.loot, cashMissed: input.profile.lootMissed, weakSpots: situations, upgradeLevelsOwned: input.owned.upg, extraLivesInBag: input.owned.lives })}

LAST RUNS (oldest first): ${input.profile.recent.length ? JSON.stringify(input.profile.recent) : 'none yet: this is a new player'}

ITEMS YOU MAY PICK (matched to the weak spots, cheapest next level shown):
${pool.map((s) => `- ${s.id}: ${s.name}, costs ${nextCost(s.id, input.owned)} cash. ${s.desc[Math.min(s.desc.length - 1, s.kind === 'upgrade' ? input.owned.upg[s.id] || 0 : 0)]}. Helps with: ${s.tags.join(', ')}`).join('\n')}`;
  return { system, user };
}

const REPLY_SCHEMA = {
  type: 'object',
  properties: { id: { type: 'string' }, why: { type: 'string' } },
  required: ['id', 'why'],
  additionalProperties: false,
};

let conn;
async function callAI(system, user) {
  conn ??= aiConnection(AI_TIMEOUT_MS);
  return askAI(conn, { system, user, schema: REPLY_SCHEMA, name: 'shop_advice', maxTokens: 400 });
}

// ---------------------------------------------------------------- 5. validate
function validate(out, pool, rules) {
  const errors = [];
  let id = String(out?.id || '');
  if (!pool.some((s) => s.id === id)) { errors.push(`id "${id}" not in the retrieved list`); id = rules.id; }
  let why = typeof out?.why === 'string' ? out.why.trim() : '';
  if (!why || why.length > MAX_WHY || BLOCKED.test(why)) { errors.push('reason missing, too long or not clean'); why = id === rules.id ? rules.why : 'A good next buy for how you run.'; }
  return { id, why, errors };
}

// ---------------------------------------------------------------- handler
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const t0 = Date.now();
  const input = sanitize(body || {});
  const situations = profileSituations(input.profile);
  const pool = retrieveShop(situations, input.owned, 3);
  const base = { situations, retrieved: pool.map((s) => s.id) };
  const rules = ruleAdvice(situations, input.owned, input.cash);
  if (!rules) return res.status(200).json({ ...base, source: 'rules', model: null, pick: null, why: 'You own everything in the shop.', validator: { errors: [] }, ms: Date.now() - t0 });

  if (!aiKey()) {
    return res.status(200).json({ ...base, source: 'rules', model: null, pick: rules.id, why: rules.why, note: 'No AI key set', validator: { errors: [] }, ms: Date.now() - t0 });
  }
  try {
    const { system, user } = buildPrompt(input, situations, pool);
    const { text, model } = await callAI(system, user);
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('no JSON in reply');
    const { id, why, errors } = validate(JSON.parse(text.slice(a, b + 1)), pool, rules);
    return res.status(200).json({ ...base, source: 'ai', model, ai: modelName(model), via: conn.via, pick: id, why, validator: { errors }, ms: Date.now() - t0 });
  } catch (err) {
    return res.status(200).json({ ...base, source: 'rules', model: null, pick: rules.id, why: rules.why, note: `AI unavailable: ${err.message}`, validator: { errors: [] }, ms: Date.now() - t0 });
  }
}

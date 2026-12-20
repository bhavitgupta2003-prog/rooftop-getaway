// POST /api/missions — the Hunter sets three personal missions from how you have been playing.
//  1. Input:      the game posts the player's profile (lifetime totals + their last few solo runs).
//  2. Processing: turn the profile into weakness tags (situations), strongest first.
//  3. Context:    retrieve the mission templates that train those weaknesses (RAG: shared/missions.js).
//  4. AI:         Claude Haiku 5.5 picks three missions, sets each target and stage, and writes
//                 one short factual reason per mission. JSON only (structured output).
//  5. Validate:   IDs must be from the retrieved list, all different; targets inside each template's
//                 range; stages must be open; reasons short and clean. Bad fields fall back to rules.
//  5a.            Whole reply falls back to the rule-based picks if there is no key, an error, or no reply in 5 s.

import Anthropic from '@anthropic-ai/sdk';
import { claudeConnection, claudeKey } from '../shared/claude-connection.js';
import { profileSituations, retrieveMissions, ruleMissions, fairTarget } from '../shared/missions.js';

const AI_TIMEOUT_MS = 5000; // missions are set on the home screen, so there is a little more time than mid-run
const MAX_WHY = 80;
const BLOCKED = /\b(kill|die|dead|blood|stupid|idiot|hate|damn|hell|shit|fuck|bitch|ass)\b/i;

const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- 1. input
function sanitize(body) {
  const p = body?.profile || {};
  const hitsOf = (h) => ({ crate: n(h?.crate), barrier: n(h?.barrier), sign: n(h?.sign), gap: n(h?.gap) });
  const run = (r) => ({
    stage: clamp(Math.round(n(r?.stage, 1)), 1, 3), escaped: !!r?.escaped, time: clamp(n(r?.time), 0, 999),
    livesLost: clamp(n(r?.livesLost), 0, 3), falls: clamp(n(r?.falls), 0, 9), hits: hitsOf(r?.hits),
    clearedSlide: n(r?.clearedSlide), clearedJump: n(r?.clearedJump), loot: n(r?.loot), perfects: n(r?.perfects),
    tricks: n(r?.tricks), comboBest: n(r?.comboBest), smashes: n(r?.smashes), bestStreak: n(r?.bestStreak),
  });
  return {
    unlocked: clamp(Math.round(n(body?.unlocked)), 0, 2),
    exclude: (Array.isArray(body?.recentMissions) ? body.recentMissions : []).slice(-6).map(String),
    profile: {
      runs: n(p.runs), escapes: n(p.escapes), loot: n(p.loot), lootMissed: n(p.lootMissed),
      leadSum: n(p.leadSum), leadN: n(p.leadN), recent: (Array.isArray(p.recent) ? p.recent : []).slice(-5).map(run),
    },
  };
}

// ---------------------------------------------------------------- 4. prompt
function buildPrompt(input, situations, pool) {
  const system = `You set personal missions for a player of the mobile runner "Rooftop Getaway".
The player runs right automatically across city rooftops: they JUMP crates, barriers and gaps, SLIDE under hanging signs,
DASH to smash boxes, grab cash bags and escape to a helicopter at the end of each stage. There are 3 stages.

Pick exactly 3 missions from the list you are given. Rules:
- Each mission should train a different weak spot when the player has several; stretch the player, never punish.
- n: the target. It MUST be inside the mission's range. Aim about 20-40% above what the player managed recently,
  so it is reachable in a few tries. For time missions (seconds), set a time a few seconds faster than their best escape.
- stage: for missions marked "needs a stage", pick an open stage (1 to ${input.unlocked + 1}); otherwise 0.
- why: one short factual reason in second person that uses the player's numbers, e.g. "You hit 5 signs in your last 2 runs".
  Max ${MAX_WHY} characters. No taunts, no jokes.
- summary: one short sentence on what you are training overall. Max ${MAX_WHY} characters.

Reply with ONLY JSON: {"missions":[{"id":"m01","n":5,"stage":0,"why":"..."}, ...3 items], "summary":"..."}`;

  const user = `PLAYER: ${JSON.stringify({ runs: input.profile.runs, escapes: input.profile.escapes, openStages: input.unlocked + 1, weakSpots: situations })}

LAST RUNS (oldest first): ${input.profile.recent.length ? JSON.stringify(input.profile.recent) : 'none yet: this is a new player'}

MISSIONS YOU MAY PICK (matched to the weak spots):
${pool.map((m) => `- ${m.id}: "${m.text}" | range ${m.min}-${m.max}${m.stage ? ' | needs a stage' : ''} | trains: ${m.tags.join(', ')}`).join('\n')}`;
  return { system, user };
}

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    missions: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, n: { type: 'integer' }, stage: { type: 'integer' }, why: { type: 'string' } },
        required: ['id', 'n', 'stage', 'why'],
        additionalProperties: false,
      },
    },
    summary: { type: 'string' },
  },
  required: ['missions', 'summary'],
  additionalProperties: false,
};

let conn;            // created on first use: { client, model, via }
let plainJSON = false; // set if the provider refuses schema-constrained output; the prompt still asks for JSON
async function callClaude(system, user) {
  // One retry-free attempt with a hard timeout: the game falls back to rules instead of waiting.
  conn ??= claudeConnection(AI_TIMEOUT_MS);
  const ask = () => conn.client.messages.create({
    model: conn.model,
    max_tokens: 1024, // Haiku 5.5 thinks by default and thinking counts toward max_tokens
    // Low effort keeps each decision fast and cheap; the schema keeps the reply valid JSON.
    // (No temperature: Haiku 5.5 rejects non-default sampling.)
    output_config: plainJSON ? { effort: 'low' } : { effort: 'low', format: { type: 'json_schema', schema: REPLY_SCHEMA } },
    system,
    messages: [{ role: 'user', content: user }],
  });
  try {
    let msg;
    try {
      msg = await ask();
    } catch (err) {
      // Through OpenRouter, fall back once to prompt-only JSON if the schema option is not accepted.
      if (conn.via !== 'openrouter' || plainJSON || !(err instanceof Anthropic.BadRequestError)) throw err;
      plainJSON = true;
      msg = await ask();
    }
    if (msg.stop_reason === 'refusal') throw new Error('model declined the request');
    if (msg.stop_reason === 'max_tokens') throw new Error('reply cut off at max_tokens');
    // Read blocks by type: a reply can start with a thinking block before the text.
    return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) throw new Error(`slower than ${AI_TIMEOUT_MS / 1000}s`);
    if (err instanceof Anthropic.AuthenticationError) throw new Error(`API key rejected by ${conn.via === 'openrouter' ? 'OpenRouter' : 'Anthropic'}`);
    if (err instanceof Anthropic.PermissionDeniedError) throw new Error('key has no access to this model, or no credit left');
    if (err instanceof Anthropic.RateLimitError) throw new Error('rate limited');
    if (err instanceof Anthropic.APIError) throw new Error(`Claude API ${err.status ?? ''}: ${String(err.message).slice(0, 600)}`);
    throw err;
  }
}

// ---------------------------------------------------------------- 5. validate
export function validateMissions(out, input, pool, rules) {
  const errors = [], picked = [];
  const clean = (s) => typeof s === 'string' && s.trim().length > 0 && s.length <= MAX_WHY && !BLOCKED.test(s);
  for (const m of Array.isArray(out?.missions) ? out.missions : []) {
    if (picked.length >= 3) break;
    const t = pool.find((x) => x.id === m?.id);
    if (!t) { errors.push(`mission "${m?.id}" is not one of the matched missions`); continue; }
    if (picked.some((x) => x.id === t.id)) { errors.push(`mission ${t.id} picked twice`); continue; }
    let target = Math.round(n(m.n, NaN));
    if (!Number.isFinite(target) || target < t.min || target > t.max) { errors.push(`${t.id}: target ${m.n} outside ${t.min}-${t.max}`); target = Number.isFinite(target) ? clamp(target, t.min, t.max) : fairTarget(t.id, input.profile); }
    let stage = null;
    if (t.stage) {
      stage = Math.round(n(m.stage));
      if (stage < 1 || stage > input.unlocked + 1) { errors.push(`${t.id}: stage ${m.stage} is not open`); stage = input.unlocked + 1; }
    }
    let why = clean(m.why) ? m.why.trim() : null;
    if (!why) { errors.push(`${t.id}: reason missing, too long or not clean`); why = rules.find((r) => r.id === t.id)?.why || 'Picked for you'; }
    picked.push({ id: t.id, n: target, stage, why });
  }
  for (const r of rules) if (picked.length < 3 && !picked.some((x) => x.id === r.id)) { errors.push(`filled ${r.id} from rules`); picked.push(r); }
  const summary = clean(out?.summary) ? out.summary.trim() : '';
  return { missions: picked, summary, errors };
}

// ---------------------------------------------------------------- handler
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const t0 = Date.now();
  const input = sanitize(body || {});
  const situations = profileSituations(input.profile);
  let pool = retrieveMissions(situations, { k: 6, exclude: input.exclude });
  if (pool.length < 3) pool = retrieveMissions(situations, { k: 6 });
  const rules = ruleMissions(input.profile, { unlocked: input.unlocked, exclude: input.exclude });
  const base = { situations, retrieved: pool.map((m) => m.id) };

  if (!claudeKey()) {
    return res.status(200).json({ ...base, source: 'rules', model: null, missions: rules, summary: '', note: 'No Claude key set (ANTHROPIC_API_KEY or OPENROUTER_API_KEY)', validator: { errors: [] }, ms: Date.now() - t0 });
  }
  try {
    const { system, user } = buildPrompt(input, situations, pool);
    const text = await callClaude(system, user);
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('no JSON in reply');
    const { missions, summary, errors } = validateMissions(JSON.parse(text.slice(a, b + 1)), input, pool, rules);
    return res.status(200).json({ ...base, source: 'claude', model: conn.model, via: conn.via, missions, summary, validator: { errors }, ms: Date.now() - t0 });
  } catch (err) {
    return res.status(200).json({ ...base, source: 'rules', model: null, missions: rules, summary: '', note: `Claude unavailable: ${err.message}`, validator: { errors: [] }, ms: Date.now() - t0 });
  }
}


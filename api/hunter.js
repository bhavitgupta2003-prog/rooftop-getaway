// POST /api/hunter — the Hunter's brain. Follows the component map step by step:
//  4. Input:      the game posts the player's stats for the section they just ran + the level.
//  5. Processing: identify the weakest skill and the mistake tags (situations).
//  6. Context:    match tags against our two data sets (RAG): rooftop sections + tips.
//  7. Processing: build the prompt from stats + matches + rules.
//  8. AI:         Claude Haiku 5.5 returns JSON: section ID, Hunter speed, focus skill, taunt, tip.
//  9. Processing: validate the reply (JSON, section ID, speed, text).
//  9a.            rule-based fallback if the reply is invalid or slower than 4 seconds.
// The game then applies the section and Hunter speed (11) and shows the taunt and tip (12).

import Anthropic from '@anthropic-ai/sdk';
import { claudeConnection, claudeKey } from '../shared/claude-connection.js';
import { retrieveChunks, sectionById, SKILLS } from '../shared/library.js';
import { retrieveTips, tipById, situationsFrom } from '../shared/tips.js';

// Component map 9a: fall back if the AI is too slow. The request is sent one section ahead
// (about 7 s of play), so 4 s still lands before the player reaches the next section.
const AI_TIMEOUT_MS = 4000;
const MAX_TEXT = 90;        // character limit for taunts and tips
// Hunter speed is 1 (slow) to 10 (relentless). Each level allows a fair band.
const SPEED_BAND = { 1: [1, 6], 2: [3, 8], 3: [5, 10] };
const BASE_SPEED = { 1: 3, 2: 5, 3: 7 };

const TAUNTS = {
  jump: ['You trip over boxes like a tourist. More crates ahead.', 'Lift your feet, thief. I stacked the roof for you.'],
  slide: ['Those neon signs keep finding your head. Duck if you can.', 'I hung more signs. Mind your head.'],
  gap: ['You hesitate at every edge. The next gaps are wider.', 'Mind the gap. You never do.'],
  mixed: ['Clean run so far. I am only warming up.', 'You run well. Let us see how you run tired.'],
  early: ['You always jump too early. I have noticed.'],
  late: ['Always jumping at the last second. One day you will be late.'],
};

// Words a family-friendly taunt or tip must never contain.
const BLOCKED = /\b(kill|die|dead|blood|stupid|idiot|hate|damn|hell|shit|fuck|bitch|ass)\b/i;

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- 4. input
function sanitize(body) {
  const hitsOf = (h) => ({ crate: n(h?.crate), barrier: n(h?.barrier), sign: n(h?.sign), gap: n(h?.gap) });
  const level = clamp(Math.round(n(body?.level, 1)), 1, 3);
  const s = body?.stats || {};
  return {
    level,
    sectionIndex: clamp(Math.round(n(body?.sectionIndex ?? body?.chunkIndex, 1)), 1, 20),
    recentIds: (Array.isArray(body?.recentIds) ? body.recentIds : []).slice(-3).map(String),
    stats: {
      hits: hitsOf(s.hits), recentHits: hitsOf(s.recentHits),
      jumps: n(s.jumps), avgJumpLead: s.avgJumpLead == null ? null : n(s.avgJumpLead),
      slides: n(s.slides), loot: n(s.loot), lootMissed: n(s.lootMissed), catches: n(s.catches), livesLeft: n(s.livesLeft, 3),
    },
    // Earlier levels from THIS session only (not saved between sessions).
    history: (Array.isArray(body?.history) ? body.history : []).slice(-5).map((h) => ({
      level: clamp(Math.round(n(h?.level, 1)), 1, 3),
      result: h?.result === 'escaped' ? 'escaped' : 'caught',
      hits: hitsOf(h?.hits), catches: n(h?.catches),
    })),
  };
}

// ---------------------------------------------------------------- 5. identify weakness
function analyse({ stats, history }) {
  const total = { crate: 0, barrier: 0, sign: 0, gap: 0 };
  for (const k of Object.keys(total)) total[k] = stats.hits[k] + 2 * stats.recentHits[k];
  if (Object.values(total).every((v) => v === 0)) {
    for (const h of history.slice(-2)) for (const k of Object.keys(total)) total[k] += h.hits[k];
  }
  const [topType, topVal] = Object.entries(total).sort((a, b) => b[1] - a[1])[0];
  const weakness = topVal === 0 ? 'mixed' : topType === 'sign' ? 'slide' : topType === 'gap' ? 'gap' : 'jump';
  const lead = stats.avgJumpLead;
  const timing = lead == null || stats.jumps < 3 ? 'unknown' : lead > 190 ? 'early' : lead < 80 ? 'late' : 'good';
  const recent = Object.values(stats.recentHits).reduce((a, b) => a + b, 0);
  const struggling = stats.catches >= 1 || recent >= 3 || stats.livesLeft <= 1;
  const situations = situationsFrom(stats, timing);
  return { weakness, timing, struggling, recentMistakes: recent, situations };
}

function memoryNoteFrom(history) {
  const m = history[history.length - 1];
  if (!m) return 'No file on you yet. The Hunter is watching this run.';
  const worst = Object.entries(m.hits).sort((a, b) => b[1] - a[1])[0];
  const names = { crate: 'crates', barrier: 'barriers', sign: 'neon signs', gap: 'gaps' };
  const what = worst[1] > 0 ? `you hit ${worst[1]} ${names[worst[0]]}` : 'you ran clean';
  return `Hunter's file: on level ${m.level} ${what} and ${m.result === 'escaped' ? 'escaped' : 'got caught'}.`;
}

// ---------------------------------------------------------------- 9a. rule-based fallback
function ruleBased(input, profile, sections, tips) {
  const section = sections[0]; // best tag match (the last 2 sections used are already excluded)
  const [lo, hi] = SPEED_BAND[input.level];
  const hunterSpeed = clamp(BASE_SPEED[input.level] + (profile.struggling ? -1 : 1), lo, hi);
  const taunt = profile.timing === 'early' || profile.timing === 'late' ? pick(TAUNTS[profile.timing]) : pick(TAUNTS[profile.weakness]);
  const tip = tips[0] || tipById('t13');
  return { sectionId: section.id, hunterSpeed, focusSkill: profile.weakness, taunt, tipId: tip.id, tip: tip.text };
}

// ---------------------------------------------------------------- 7. build prompt
function buildPrompt(input, profile, sections, tips) {
  const [lo, hi] = SPEED_BAND[input.level];
  const system = `You are the brain of THE HUNTER, a relentless rooftop security chief in the mobile game "Rooftop Getaway".
The player is a thief who runs right automatically across city rooftops. They JUMP over crates, barriers and the gaps between buildings, and SLIDE under hanging neon signs. You chase them.

After each rooftop section you decide what happens next:
1. sectionId: pick the next section. You MUST choose one of the section IDs you are given. Pick the one that best tests the player's weakest skill while staying fair.
2. hunterSpeed: an integer from ${lo} to ${hi} (level ${input.level} of 3). Chase harder when the player runs clean, ease off a little when they are struggling.
3. focusSkill: the skill you are targeting: "jump", "slide", "gap" or "mixed".
4. taunt: one line the Hunter radios to the player, in character, about their habits. Max ${MAX_TEXT} characters. Family-friendly: no swearing, no violence.
5. tipId and tip: choose one of the tips you are given (tipId) and rewrite it in your own words as friendly advice to the player. Keep its meaning. Max ${MAX_TEXT} characters.

Reply with ONLY a JSON object, no markdown:
{"sectionId":"...","hunterSpeed":5,"focusSkill":"jump","taunt":"...","tipId":"t01","tip":"...","reasoning":"one short sentence"}`;

  const user = `PLAYER STATS (level ${input.level}, after section ${input.sectionIndex - 1}):
${JSON.stringify({ ...input.stats, weakestSkill: profile.weakness, jumpTiming: profile.timing, struggling: profile.struggling, mistakes: profile.situations })}

EARLIER LEVELS THIS SESSION: ${input.history.length ? JSON.stringify(input.history) : 'none'}

SECTIONS YOU MAY PICK (matched to weakest skill "${profile.weakness}" and level ${input.level}):
${sections.map((s) => `- ${s.id} (skill: ${s.tags.join('/')}, difficulty ${s.difficulty}): ${s.note}`).join('\n')}

TIPS YOU MAY USE (matched to the player's mistakes):
${tips.map((t) => `- ${t.id}: ${t.text}`).join('\n')}

Decide section ${input.sectionIndex} now.`;
  return { system, user };
}

// ---------------------------------------------------------------- 8. AI
// Structured output: the API only returns JSON that matches this shape, so the reply always parses.
// Ranges (speed band, text length, allowed IDs) are still checked by the validator in step 9.
const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    sectionId: { type: 'string' },
    hunterSpeed: { type: 'integer' },
    focusSkill: { type: 'string', enum: ['jump', 'slide', 'gap', 'mixed'] },
    taunt: { type: 'string' },
    tipId: { type: 'string' },
    tip: { type: 'string' },
    reasoning: { type: 'string' },
  },
  required: ['sectionId', 'hunterSpeed', 'focusSkill', 'taunt', 'tipId', 'tip', 'reasoning'],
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
    if (err instanceof Anthropic.APIError) throw new Error(`Claude API ${err.status ?? ''}: ${String(err.message).slice(0, 160)}`);
    throw err;
  }
}

function parseJSON(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no JSON in reply');
  return JSON.parse(text.slice(a, b + 1));
}

// ---------------------------------------------------------------- 9. validate
// Checks every field. A bad field is replaced with the rule-based value and the error is logged.
export function validateReply(out, input, sections, tips, rules) {
  const errors = [];
  const v = {};
  const [lo, hi] = SPEED_BAND[input.level];
  const cleanText = (s) => typeof s === 'string' && s.trim().length > 0 && s.length <= MAX_TEXT && !BLOCKED.test(s);

  if (sections.some((s) => s.id === out?.sectionId) && sectionById(out.sectionId)) v.sectionId = out.sectionId;
  else { errors.push(`section ID "${out?.sectionId}" is not one of the matched sections`); v.sectionId = rules.sectionId; }

  const sp = Number(out?.hunterSpeed);
  if (Number.isInteger(sp) && sp >= lo && sp <= hi) v.hunterSpeed = sp;
  else { errors.push(`hunterSpeed ${out?.hunterSpeed} outside ${lo}-${hi}`); v.hunterSpeed = Number.isFinite(sp) ? clamp(Math.round(sp), lo, hi) : rules.hunterSpeed; }

  if (SKILLS.includes(out?.focusSkill)) v.focusSkill = out.focusSkill;
  else { errors.push(`focusSkill "${out?.focusSkill}" unknown`); v.focusSkill = rules.focusSkill; }

  if (cleanText(out?.taunt)) v.taunt = out.taunt.trim();
  else { errors.push('taunt missing, too long or not family-friendly'); v.taunt = rules.taunt; }

  const tip = tips.find((t) => t.id === out?.tipId);
  if (tip) v.tipId = tip.id;
  else { errors.push(`tipId "${out?.tipId}" is not one of the matched tips`); v.tipId = rules.tipId; }
  if (tip && cleanText(out?.tip)) v.tip = out.tip.trim();
  else { if (tip) errors.push('tip text missing, too long or not family-friendly'); v.tip = tipById(v.tipId)?.text || rules.tip; }

  return { reply: v, errors };
}

// ---------------------------------------------------------------- handler
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }

  const t0 = Date.now();
  const input = sanitize(body || {});
  const profile = analyse(input);
  let sections = retrieveChunks({ focus: profile.weakness, difficulty: input.level, k: 3, exclude: input.recentIds.slice(-2) });
  if (!sections.length) sections = retrieveChunks({ focus: 'mixed', difficulty: input.level, k: 3 });
  const tips = retrieveTips(profile.situations, 3);
  const rules = ruleBased(input, profile, sections, tips);
  const retrieved = { sections: sections.map((s) => s.id), tips: tips.map((t) => t.id) };
  const base = { profile, retrieved, memoryNote: memoryNoteFrom(input.history) };
  const why = `Rule-based: weakest skill is ${profile.weakness}, so ${rules.sectionId} was picked.`;

  if (!claudeKey()) {
    return res.status(200).json({ ...base, source: 'fallback', model: null, ...rules, note: 'No Claude key set (ANTHROPIC_API_KEY or OPENROUTER_API_KEY)', reasoning: why, validator: { errors: [] }, ms: Date.now() - t0 });
  }

  try {
    const { system, user } = buildPrompt(input, profile, sections, tips);
    const text = await callClaude(system, user);
    const out = parseJSON(text);
    const { reply, errors } = validateReply(out, input, sections, tips, rules);
    return res.status(200).json({
      ...base, source: 'claude', model: conn.model, via: conn.via, ...reply,
      reasoning: String(out.reasoning || '').slice(0, 200),
      validator: { errors }, ms: Date.now() - t0,
    });
  } catch (err) {
    return res.status(200).json({ ...base, source: 'fallback', model: null, ...rules, note: `Claude unavailable: ${err.message}`, reasoning: why, validator: { errors: [] }, ms: Date.now() - t0 });
  }
}

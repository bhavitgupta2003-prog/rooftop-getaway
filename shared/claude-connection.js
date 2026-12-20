// Server-side only (imported by api/hunter.js and api/missions.js): how the game reaches Claude.
//
// The key lives in an environment variable (Vercel -> Settings -> Environment Variables), never in code.
//  - An Anthropic key (sk-ant-...) talks to the Claude API directly.
//  - An OpenRouter key (sk-or-..., what the course hands out) reaches Claude through OpenRouter's
//    Anthropic-compatible endpoint, so the official Anthropic SDK and request shape stay the same.
// Either key can sit in ANTHROPIC_API_KEY; OPENROUTER_API_KEY also works for an OpenRouter key.
//
// An OpenRouter organisation can block models ("guardrails"). With no HUNTER_MODEL set, the game tries
// the Claude models below, cheapest first, and remembers the first one the key is allowed to use.
// A blocked model is refused before anything runs, so trying it costs nothing.
import Anthropic from '@anthropic-ai/sdk';

const OPENROUTER_URL = 'https://openrouter.ai/api'; // the SDK adds /v1/messages
const DEFAULT_MODEL = 'claude-haiku-5-5';
const OPENROUTER_CANDIDATES = [
  'anthropic/claude-haiku-5.5', 'anthropic/claude-haiku-4.5', 'anthropic/claude-sonnet-5.5',
  'anthropic/claude-sonnet-5', 'anthropic/claude-sonnet-4.6', 'anthropic/claude-sonnet-4.5', 'anthropic/claude-opus-5.5',
];
// Older models that reject output_config.effort (they still get the JSON schema).
const NO_EFFORT = /haiku-4[.-]5|sonnet-4[.-]5/;

// OpenRouter names models "anthropic/claude-haiku-5.5"; the Claude API names the same one "claude-haiku-5-5".
function openRouterModel(id) {
  if (id.includes('/')) return id;
  const m = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(id);
  return m ? `anthropic/claude-${m[1]}-${m[2]}.${m[3]}` : `anthropic/${id}`;
}

export function claudeKey() {
  return process.env.OPENROUTER_API_KEY || process.env.ANTHROPIC_API_KEY || '';
}

// Returns { client, models, via } or null when no key is set (the caller then uses its rules).
export function claudeConnection(timeoutMs) {
  const key = claudeKey().trim();
  if (!key) return null;
  const chosen = process.env.HUNTER_MODEL;
  if (key.startsWith('sk-or-')) {
    return {
      via: 'openrouter',
      models: chosen ? [openRouterModel(chosen)] : OPENROUTER_CANDIDATES,
      client: new Anthropic({
        apiKey: null, authToken: key, baseURL: OPENROUTER_URL, maxRetries: 0, timeout: timeoutMs,
        defaultHeaders: { 'HTTP-Referer': 'https://rooftop-getaway.vercel.app', 'X-Title': 'Rooftop Getaway' },
      }),
    };
  }
  return { via: 'anthropic', models: [chosen || DEFAULT_MODEL], client: new Anthropic({ apiKey: key, maxRetries: 0, timeout: timeoutMs }) };
}

// One request with low effort and a JSON schema. Through OpenRouter: skips models the organisation
// blocks (404), and if the schema option itself is refused (400), retries once with prompt-only JSON.
// Remembers what worked on `conn` for the next call. Returns { msg, model }.
export async function askClaude(conn, { system, user, schema, maxTokens = 1024 }) {
  conn.start ??= 0;
  let lastErr;
  for (let i = conn.start; i < conn.models.length; i++) {
    const model = conn.models[i];
    const output_config = {};
    if (!NO_EFFORT.test(model)) output_config.effort = 'low';
    if (!conn.plainJSON) output_config.format = { type: 'json_schema', schema };
    try {
      const msg = await conn.client.messages.create({
        model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }],
        ...(Object.keys(output_config).length ? { output_config } : {}),
      });
      conn.start = i;
      return { msg, model };
    } catch (err) {
      lastErr = err;
      if (conn.via !== 'openrouter') throw err;
      if (err instanceof Anthropic.NotFoundError) continue;          // model blocked or not offered: try the next
      if (err instanceof Anthropic.BadRequestError && !conn.plainJSON) { conn.plainJSON = true; i--; continue; }
      throw err;
    }
  }
  throw lastErr;
}

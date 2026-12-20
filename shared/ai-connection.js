// Server-side only (imported by api/hunter.js and api/missions.js): how the game reaches its AI model.
//
// The key lives in an environment variable (Vercel -> Settings -> Environment Variables), never in code.
// The kind of key decides the route:
//  - OpenRouter key (sk-or-..., the one the course provides): OpenRouter's chat endpoint. The course's
//    OpenRouter account only allows Google Gemini models, so the default is Gemini 3.5 Flash Lite
//    (fast and cheap enough for a decision between two rooftop sections).
//  - Anthropic key (sk-ant-...): the Claude API through the official Anthropic SDK, Claude Haiku 5.5.
// Either key can sit in ANTHROPIC_API_KEY; OPENROUTER_API_KEY also works for an OpenRouter key.
// HUNTER_MODEL overrides the model (an OpenRouter model ID, or a Claude model ID with an Anthropic key).
//
// Both routes ask for JSON that matches a schema (structured output), with low reasoning effort, no retries
// and a hard timeout. Any failure is thrown as a short message; the caller then uses its rule-based backup.
import Anthropic from '@anthropic-ai/sdk';

const OPENROUTER_CHAT = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_DEFAULT = 'google/gemini-3.5-flash-lite';
const ANTHROPIC_DEFAULT = 'claude-haiku-5-5';

export function aiKey() {
  return (process.env.OPENROUTER_API_KEY || process.env.ANTHROPIC_API_KEY || '').trim();
}

// A friendly name for the model, shown in the game ("Gemini 3.5 Flash Lite", "Claude Haiku 5.5").
export function modelName(id) {
  const base = String(id).split('/').pop().replace(/:.*/, '');
  return base.split(/[-_]/).map((w) => (/^\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1)))
    .join(' ').replace(/(\d) (\d)/g, '$1.$2');
}

// Returns { via, model, timeoutMs, client? } or null when no key is set.
export function aiConnection(timeoutMs) {
  const key = aiKey();
  if (!key) return null;
  if (key.startsWith('sk-or-')) return { via: 'openrouter', key, model: process.env.HUNTER_MODEL || OPENROUTER_DEFAULT, timeoutMs };
  return {
    via: 'anthropic', timeoutMs, model: process.env.HUNTER_MODEL || ANTHROPIC_DEFAULT,
    client: new Anthropic({ apiKey: key, maxRetries: 0, timeout: timeoutMs }),
  };
}

// One request. Returns { text, model } or throws an Error with a short, readable message.
export async function askAI(conn, { system, user, schema, name = 'reply', maxTokens = 1024 }) {
  return conn.via === 'openrouter' ? askOpenRouter(conn, { system, user, schema, name, maxTokens }) : askAnthropic(conn, { system, user, schema, maxTokens });
}

async function askOpenRouter(conn, { system, user, schema, name, maxTokens }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), conn.timeoutMs);
  let res;
  try {
    res = await fetch(OPENROUTER_CHAT, {
      method: 'POST', signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${conn.key}`, 'Content-Type': 'application/json',
        'HTTP-Referer': 'https://rooftop-getaway.vercel.app', 'X-Title': 'Rooftop Getaway',
      },
      body: JSON.stringify({
        model: conn.model,
        max_tokens: maxTokens,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
        reasoning: { effort: 'low', exclude: true }, // a quick decision; keep its reasoning out of the reply
        provider: { require_parameters: true },       // only providers that honour the JSON schema
      }),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw new Error(`slower than ${conn.timeoutMs / 1000}s`);
    throw new Error(`could not reach OpenRouter: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = String(body?.error?.message || res.statusText).slice(0, 300);
    if (res.status === 401) throw new Error('API key rejected by OpenRouter');
    if (res.status === 402) throw new Error('OpenRouter credit used up');
    if (res.status === 404) throw new Error(`model ${conn.model} not allowed for this key: ${msg}`);
    if (res.status === 429) throw new Error('rate limited');
    throw new Error(`OpenRouter ${res.status}: ${msg}`);
  }
  const choice = body.choices?.[0];
  if (choice?.finish_reason === 'length') throw new Error('reply cut off at max_tokens');
  const text = choice?.message?.content;
  if (!text) throw new Error(`empty reply${body.error?.message ? `: ${body.error.message}` : ''}`);
  return { text: Array.isArray(text) ? text.map((p) => p.text || '').join('') : text, model: body.model || conn.model };
}

async function askAnthropic(conn, { system, user, schema, maxTokens }) {
  try {
    const msg = await conn.client.messages.create({
      model: conn.model,
      max_tokens: maxTokens, // Haiku 5.5 thinks by default and thinking counts toward max_tokens
      output_config: { effort: 'low', format: { type: 'json_schema', schema } }, // no temperature: 5.x rejects it
      system,
      messages: [{ role: 'user', content: user }],
    });
    if (msg.stop_reason === 'refusal') throw new Error('model declined the request');
    if (msg.stop_reason === 'max_tokens') throw new Error('reply cut off at max_tokens');
    // Read blocks by type: a reply can start with a thinking block before the text.
    return { text: msg.content.filter((b) => b.type === 'text').map((b) => b.text).join(''), model: conn.model };
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) throw new Error(`slower than ${conn.timeoutMs / 1000}s`);
    if (err instanceof Anthropic.AuthenticationError) throw new Error('API key rejected by Anthropic');
    if (err instanceof Anthropic.PermissionDeniedError) throw new Error('key has no access to this model');
    if (err instanceof Anthropic.RateLimitError) throw new Error('rate limited');
    if (err instanceof Anthropic.APIError) throw new Error(`Claude API ${err.status ?? ''}: ${String(err.message).slice(0, 300)}`);
    throw err;
  }
}

// Server-side only (imported by api/hunter.js and api/missions.js): how the game reaches Claude.
//
// The key lives in an environment variable (Vercel -> Settings -> Environment Variables), never in code.
//  - An Anthropic key (sk-ant-...) talks to the Claude API directly.
//  - An OpenRouter key (sk-or-..., what the course hands out) reaches the same Claude model through
//    OpenRouter's Anthropic-compatible endpoint, so the official Anthropic SDK and request shape stay the same.
// Either key can sit in ANTHROPIC_API_KEY; OPENROUTER_API_KEY also works for an OpenRouter key.
import Anthropic from '@anthropic-ai/sdk';

const OPENROUTER_URL = 'https://openrouter.ai/api'; // the SDK adds /v1/messages
const DEFAULT_MODEL = 'claude-haiku-5-5';

// OpenRouter names models "anthropic/claude-haiku-5.5"; the Claude API names the same one "claude-haiku-5-5".
function openRouterModel(id) {
  if (id.includes('/')) return id;
  const m = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(id);
  return m ? `anthropic/claude-${m[1]}-${m[2]}.${m[3]}` : `anthropic/${id}`;
}

export function claudeKey() {
  return process.env.OPENROUTER_API_KEY || process.env.ANTHROPIC_API_KEY || '';
}

// Returns { client, model, via } or null when no key is set (the caller then uses its rules).
export function claudeConnection(timeoutMs) {
  const key = claudeKey().trim();
  if (!key) return null;
  const model = process.env.HUNTER_MODEL || DEFAULT_MODEL;
  if (key.startsWith('sk-or-')) {
    return {
      via: 'openrouter',
      model: openRouterModel(model),
      client: new Anthropic({
        apiKey: null, authToken: key, baseURL: OPENROUTER_URL, maxRetries: 0, timeout: timeoutMs,
        defaultHeaders: { 'HTTP-Referer': 'https://rooftop-getaway.vercel.app', 'X-Title': 'Rooftop Getaway' },
      }),
    };
  }
  return { via: 'anthropic', model, client: new Anthropic({ apiKey: key, maxRetries: 0, timeout: timeoutMs }) };
}

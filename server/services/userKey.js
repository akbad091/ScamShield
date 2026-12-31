// ============================================================
//  userKey.js is for a visitor who uses their own Groq API key.
//  THE RULE: the key is a secret of the visitor.
//    - It arrives with a request, we use it, and we forget it.
//    - Never save it: not in the database, a cookie, a file or a variable of the server.
//    - Never write it in the logs, and never send it back.
//  It has two functions:
//    1. readUserKey    -> check the key and the model of a request
//    2. listUserModels -> ask Groq if the key works, and which models it has
// ============================================================

import { AIError } from './aiService.js';

const MODELS_URL = 'https://api.groq.com/openai/v1/models';

// The models that can follow our strict JSON schema.
// The visitor can only choose from this list.
const USABLE_MODELS = [
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B (fast)' },
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B (stronger)' },
  { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B (also reads images)' },
];

// Only letters and numbers after gsk_. So the key cannot add a new line to the request.
const KEY_PATTERN = /^gsk_[A-Za-z0-9]{20,200}$/;

// Returns: { apiKey } or { error }
function checkKey(value) {
  const apiKey = typeof value === 'string' ? value.trim() : '';
  if (apiKey.startsWith('xai-')) {
    return { error: 'This is a key of Grok (xAI). ScamShield needs a key of Groq: console.groq.com/keys' };
  }
  if (!KEY_PATTERN.test(apiKey)) return { error: 'This is not a Groq API key. It starts with gsk_' };
  return { apiKey };
}

// ---------- FUNCTION 1: readUserKey ----------
// Takes:   body -> the request
// Returns: {}                 if the visitor has no key: we use the key of the site
//          { apiKey, model }  if they are correct
//          { error }          if there is a problem
// Used in: server/routes/analyze.js
function readUserKey(body) {
  if (body?.apiKey === undefined) return {};
  const { apiKey, error } = checkKey(body.apiKey);
  if (error) return { error };
  if (!USABLE_MODELS.some(({ id }) => id === body.model)) return { error: 'Please choose a model from the list.' };
  return { apiKey, model: body.model };
}

// ---------- FUNCTION 2: listUserModels ----------
// Returns: a list of { id, label }
// Throws:  an AIError. Its detail never contains the key or the answer of Groq.
// Used in: server/routes/models.js
async function listUserModels(apiKey) {
  let response;
  let body;
  try {
    response = await fetch(MODELS_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000), // stop after 10 seconds
    });
    body = await response.json().catch(() => null);
  } catch (err) {
    // err.name is only the type of the problem, for example TimeoutError.
    throw new AIError(`Could not check a user key (${err.name})`, 'Could not reach Groq. Please try again.', 504);
  }
  if (response.status === 401) throw new AIError('Groq refused a user key', 'Groq refused your API key. Check it and try again.', 401);
  if (!response.ok || !Array.isArray(body?.data)) {
    throw new AIError(`Groq ${response.status} for a user key`, 'Groq could not check your key. Please try again.');
  }

  const available = new Set(body.data.map((model) => model?.id));
  const models = USABLE_MODELS.filter(({ id }) => available.has(id));
  if (models.length === 0) throw new AIError('No usable model for a user key', 'This key has no model that works with ScamShield.', 400);
  return models;
}

// ---------- EXPORT ----------
export { checkKey, readUserKey, listUserModels };

// ============================================================
//  userKey.js is for a visitor who uses their own API key.
//  The key can come from any company in companies.js.
//  THE RULE: the key is a secret of the visitor.
//    - It arrives with a request, we use it, and we forget it.
//    - Never save it: not in the database, a cookie, a file or a variable of the server.
//    - Never write it in the logs, and never send it back.
//    - Send it only to its own company.
//  It has three functions:
//    1. checkKey       -> check the key and find its company
//    2. readUserKey    -> check the key and the model of a request
//    3. listUserModels -> ask the company if the key works, and which models it has
// ============================================================

import { AIError } from './providers.js';
import { COMPANIES, findCompany } from './companies.js';

// No space and no new line. So the key cannot add something to the request.
const KEY_PATTERN = /^[\w.-]{20,300}$/;
const MODEL_PATTERN = /^[\w.:/~@-]{1,120}$/;

// ---------- FUNCTION 1: checkKey ----------
// Takes:   body -> { apiKey, company }. company is optional.
// Returns: { apiKey, company } or { error }
function checkKey(body) {
  const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
  if (!KEY_PATTERN.test(apiKey)) return { error: 'This is not an API key. Copy it again, without spaces.' };
  const company = findCompany(apiKey, body.company);
  if (!company) return { error: 'We do not recognize this key. Please choose the company of your key in the list.' };
  return { apiKey, company };
}

// ---------- FUNCTION 2: readUserKey ----------
// Takes:   body -> the request
// Returns: {}                          if the visitor has no key: we use the keys of the site
//          { apiKey, company, model }  if they are correct
//          { error }                   if there is a problem
// Used in: server/routes/analyze.js
function readUserKey(body) {
  if (body?.apiKey === undefined) return {};
  const { apiKey, company, error } = checkKey(body);
  if (error) return { error };
  const { model } = body;
  const { models } = COMPANIES[company];
  const isUsable = typeof model === 'string' && MODEL_PATTERN.test(model) && (!models || models.some(({ id }) => id === model));
  if (!isUsable) return { error: 'Please choose a model from the list.' };
  return { apiKey, company, model };
}

// ---------- FUNCTION 3: listUserModels ----------
// Takes:   the result of checkKey
// Returns: a list of { id, label }
// Throws:  an AIError. Its detail never contains the key or the answer of the company.
// Used in: server/routes/models.js
async function listUserModels({ apiKey, company }) {
  const { name, modelsUrl, modelsHeaders, pickModels } = COMPANIES[company];
  let response;
  let body;
  try {
    response = await fetch(modelsUrl, {
      headers: modelsHeaders ? modelsHeaders(apiKey) : { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000), // stop after 10 seconds
    });
    body = await response.json().catch(() => null);
  } catch (err) {
    // err.name is only the type of the problem, for example TimeoutError.
    throw new AIError(`Could not check a user key at ${name} (${err.name})`, `Could not reach ${name}. Please try again.`, 504);
  }
  // This request has only the key, so 400 also means a wrong key (xAI and Gemini).
  if ([400, 401, 403].includes(response.status)) {
    throw new AIError(`${name} refused a user key`, `${name} refused your API key. Check it and try again.`, 401);
  }
  if (!response.ok || !Array.isArray(body?.data)) {
    throw new AIError(`${name} ${response.status} for a user key`, `${name} could not check your key. Please try again.`);
  }

  const models = pickModels(body.data.filter((model) => typeof model?.id === 'string'));
  if (models.length === 0) throw new AIError(`No usable model for a user key at ${name}`, 'This key has no model that works with ScamShield.', 400);
  return models;
}

// ---------- EXPORT ----------
export { checkKey, readUserKey, listUserModels };

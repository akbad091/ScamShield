// ============================================================
//  providers.js sends the requests to the AI companies (companies.js).
//  A "target" is one model that we can ask: { provider, model, apiKey }.
//  It has three parts:
//    1. AIError       -> our own type of error
//    2. chooseTargets -> which models we can ask, and in which order
//    3. askModel      -> sends one request to one model
// ============================================================

import { COMPANIES } from './companies.js';

// ---------- PART 1: AIError ----------
// Job:   an error with two messages: one for us, one for the user.
// Takes: detail        -> the real problem (only for the server)
//        publicMessage -> a simple message for the user
//        status        -> the HTTP code (502 if we do not give one)
// Used in: aiService.js, userKey.js and server/routes/
class AIError extends Error {
  constructor(detail, publicMessage, status = 502) {
    super(detail); // give the detail to the normal Error. We read it with err.message.
    this.publicMessage = publicMessage;
    this.status = status;
  }
}

// ---------- PART 2: chooseTargets ----------
const textModel = () => process.env.GROQ_MODEL || 'openai/gpt-oss-20b';
const visionModel = () => process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b';
// We tested them in December 2026: 4 to 12 seconds for an answer.
// A list with commas. Keep ":free" at the end of a name: without it, you pay.
const openRouterModels = () =>
  (process.env.OPENROUTER_MODELS || 'prime-intellect/intellect-4:free,z-ai/glm-5.3:free')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
const geminiModel = () => process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

// The rules of Google: a website cannot offer the FREE Gemini to people in the
// European Economic Area, Switzerland and the United Kingdom.
// The last line: parts of France and Finland that have their own code.
const NO_FREE_GEMINI = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE',
  'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  'IS', 'LI', 'NO', 'CH', 'GB',
  'GF', 'GP', 'MQ', 'YT', 'RE', 'MF', 'AX',
]);

// Does the site have a key for an AI?
// Used in: server.js
const isAIConfigured = () => 
  Boolean(process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY);

// Job:     make the list of models that can analyze a text. We ask the first one,
//          and the next one only if there is a problem.
// Takes:   userKey -> { apiKey, company, model } of the visitor, or {} for the keys of the site
//          country -> the country of the visitor, for example "MA" (can be undefined)
// Returns: a list of targets. It is empty when the site has no key.
// The keys never mix. If the key of the visitor has a problem, we do not use
// the keys of the site, and we do not change the model that they chose.
function chooseTargets({ apiKey, company, model }, country) {
  if (apiKey) return [{ provider: COMPANIES[company], model, apiKey, isUserKey: true }];

  const targets = [];
  if (process.env.GROQ_API_KEY) {
    // A Set removes a repeated name, if .env has the same model two times.
    for (const name of new Set([textModel(), visionModel()])) {
      targets.push({ provider: COMPANIES.groq, model: name, apiKey: process.env.GROQ_API_KEY });
    }
  }
  if (process.env.OPENROUTER_API_KEY) {
    for (const name of new Set(openRouterModels())) {
      targets.push({ provider: COMPANIES.openrouter, model: name, apiKey: process.env.OPENROUTER_API_KEY });
    }
  }
  if (process.env.GEMINI_API_KEY && !NO_FREE_GEMINI.has(country)) {
    targets.push({ provider: COMPANIES.gemini, model: geminiModel(), apiKey: process.env.GEMINI_API_KEY });
  }
  return targets;
}

// Job:     choose the model that reads the images. Groq has a special model for this.
//          In the other companies, the model of the visitor reads the image too.
// Returns: a target, or undefined if there is no key
function chooseImageReader([target]) {
  if (target?.provider !== COMPANIES.groq) return target;
  return { ...target, model: visionModel() };
}

// ---------- PART 3: askModel ----------
// Job:     send one request to one model.
// Takes:   target  -> which model, and with which key
//          request -> the messages and the settings
//          signal  -> stops the request when it is too slow
// Returns: { text, isCut }. isCut = the answer was too long and it is not complete.
// Throws:  an AIError. isKeyRefused is true when the key is wrong.
//          companyStatus is the real code of the company.
async function askModel(target, request, signal) {
  const { provider, model, apiKey } = target;
  // We use let (not const) because the values come later, inside try.
  let response;
  let body;
  try {
    response = await fetch(provider.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ model, ...request }),
    });
    body = await response.json().catch((err) => {
      if (err.name === 'TimeoutError') throw err; // too slow
      return null; // it is not JSON: no crash
    });
  } catch (err) {
    // We are here if there is no answer: too slow, or no internet.
    if (err.name === 'TimeoutError') {
      throw new AIError(`${provider.name} timeout (${model})`, 'The AI took too long to answer. Please try again.', 504);
    }
    throw new AIError(`${provider.name}: ${err.message}`, 'Could not reach the AI service. Check the internet connection.');
  }
  // response.ok is true when the code is 200 to 299.
  // OpenRouter can send an error with the code 200, so we also look in the body.
  const choice = body?.choices?.[0];
  // Gemini can put its error in a list.
  const problem = (Array.isArray(body) ? body[0] : body)?.error ?? choice?.error;
  if (response.ok && !problem) {
    return { text: choice?.message?.content ?? '', isCut: choice?.finish_reason === 'length' };
  }

  const reason = typeof problem === 'string' ? problem : problem?.message;
  // Some companies answer 400, not 401, for a wrong key.
  const isKeyRefused = response.status === 401 || (response.status === 400 && /api key/i.test(reason));
  const error = target.isUserKey
    ? userKeyError(provider, isKeyRefused ? 401 : response.status, model)
    : siteKeyError(provider, response.status, model, reason);
  error.isKeyRefused = isKeyRefused;
  error.companyStatus = response.status;
  throw error;
}

// The detail is for our logs. 429 = too many requests: the free limit is finished for now.
function siteKeyError(provider, status, model, reason) {
  const detail = `${provider.name} ${status} (${model}): ${reason || 'unknown error'}`;
  return status === 429
    ? new AIError(detail, 'The free AI limit was reached. Please wait a minute and try again.', 429)
    : new AIError(detail, 'The AI service returned an error. Please try again.');
}

// The key belongs to the visitor, so we do not write the message of the company in
// our logs: it can contain private details, for example the name of their account.
function userKeyError({ name }, status, model) {
  const detail = `${name} ${status} (${model}) with a user key`;
  if (status === 401) return new AIError(detail, `${name} refused your API key. Check it and try again.`, 401);
  if (status === 402) return new AIError(detail, `Your ${name} account has no credit. Add credit, or choose a free model.`, 402);
  if (status === 429) return new AIError(detail, 'The limit of your API key was reached. Wait a minute, or choose another model.', 429);
  return new AIError(detail, `${name} returned an error for your API key. Try again, or choose another model.`);
}

// ---------- EXPORT ----------
export { AIError, isAIConfigured, chooseTargets, chooseImageReader, askModel };

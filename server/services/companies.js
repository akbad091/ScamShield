// ============================================================
//  companies.js is the list of the AI companies that we know.
//  All of them understand the same type of request (the "OpenAI" format),
//  with small differences. This file has only these differences.
//
//  SECURITY: the addresses are written here and never come from the visitor.
//  So nobody can make our server send a key to another address.
//
//    name         -> the name for the visitor
//    keyStart     -> how a key of this company starts, if it is special
//    url          -> the address that analyzes
//    modelsUrl    -> the address that gives the list of models
//    analysis     -> extra settings to analyze a text
//    read         -> extra settings to read an image
//    tokensName   -> the name of the setting for the maximum size of the answer
//    maxTokens    -> this maximum. The thinking of the AI is often counted too.
//    maxReadTokens-> the same, for the text of an image
//    maxTryMs     -> how long we wait before we ask the next model (site keys only)
//    hidesContact -> true = hide emails and long numbers before we send the text
//    hasSchema    -> true = the company can force the shape of the answer
//    pickModels   -> keeps only the models that can analyze a message
// ============================================================

const DEFAULTS = {
  analysis: {},
  read: {},
  tokensName: 'max_completion_tokens',
  maxTokens: 8192,
  maxReadTokens: 4096,
  hidesContact: true,
  hasSchema: true,
};

// Our tested Groq models. They can all follow our strict JSON schema.
const GROQ_MODELS = [
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B (fast)' },
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B (stronger)' },
  { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B' },
];

// Job:     make a function that keeps the models with a good name.
// Takes:   good -> the name must match, bad -> the name must not match
const pickByName = (good, bad = /$^/) => (list) =>
  list
    .map((model) => ({ ...model, id: model.id.replace(/^models\//, '') }))
    .filter(({ id }) => good.test(id) && !bad.test(id))
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0)) // the newest first, if we have the date
    .map((model) => ({ id: model.id, label: model.display_name || model.id }));

const withImageNote = (name, canSee) => (canSee ? `${name} - reads images` : name);

// The free models first.
function pickOpenRouter(list) {
  const usable = list.filter((model) =>
    model.supported_parameters?.includes('structured_outputs') && model.architecture?.output_modalities?.includes('text'));
  const isFree = ({ id }) => id.endsWith(':free');
  return [...usable.filter(isFree), ...usable.filter((model) => !isFree(model))]
    .map((model) => ({ id: model.id, label: withImageNote(model.name || model.id, model.architecture.input_modalities?.includes('image')) }));
}

const COMPANIES = {
  groq: {
    ...DEFAULTS,
    name: 'Groq',
    keyStart: /^gsk_/,
    url: 'https://api.groq.com/openai/v1/chat/completions',
    modelsUrl: 'https://api.groq.com/openai/v1/models',
    // include_reasoning: false = do not send us the thinking
    analysis: { include_reasoning: false, temperature: 0.2, reasoning_effort: 'low' },
    read: { include_reasoning: false, temperature: 0, reasoning_effort: 'none' },
    maxTokens: 2048,
    maxReadTokens: 800, // the vision model has a limit of 1000 output tokens per minute
    maxTryMs: 5000,
    hidesContact: false,
    models: GROQ_MODELS, // the visitor can only choose one of these
    pickModels: (list) => GROQ_MODELS.filter(({ id }) => list.some((model) => model.id === id)),
  },
  openrouter: {
    ...DEFAULTS,
    name: 'OpenRouter',
    keyStart: /^sk-or-/,
    url: 'https://openrouter.ai/api/v1/chat/completions',
    modelsUrl: 'https://openrouter.ai/api/v1/models/user',
    analysis: { temperature: 0.2, reasoning_effort: 'low' },
    maxTokens: 4096,
    maxTryMs: 12000, // the free models are slower than Groq
    pickModels: pickOpenRouter,
  },
  gemini: {
    ...DEFAULTS,
    name: 'Google Gemini',
    keyStart: /^(?:AIza|AQ\.)/,
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/models',
    analysis: { temperature: 0.2, reasoning_effort: 'low' },
    maxTokens: 4096,
    maxTryMs: 8000,
    pickModels: pickByName(/^gemini-/, /embedding|image|tts|audio|live|robotics|computer|research/),
  },
  // The new models of OpenAI and Claude refuse "temperature": we do not send it.
  openai: {
    ...DEFAULTS,
    name: 'OpenAI',
    keyStart: /^sk-(?:proj|svcacct)-/,
    url: 'https://api.openai.com/v1/chat/completions',
    modelsUrl: 'https://api.openai.com/v1/models',
    // The old GPT-4 and GPT-3.5 cannot follow a schema. The "pro" models need another address.
    pickModels: pickByName(/^(?:gpt-|o\d)/, /^gpt-3|^gpt-4(?:-|$)|-pro|audio|realtime|image|tts|transcribe|search|codex|research|live/),
  },
  anthropic: {
    ...DEFAULTS,
    name: 'Claude (Anthropic)',
    keyStart: /^sk-ant-/,
    url: 'https://api.anthropic.com/v1/chat/completions',
    modelsUrl: 'https://api.anthropic.com/v1/models?limit=100',
    // The list of models is not in the "OpenAI" format: the key has another header.
    modelsHeaders: (apiKey) => ({ 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }),
    pickModels: pickByName(/^claude-/),
  },
  xai: {
    ...DEFAULTS,
    name: 'xAI (Grok)',
    keyStart: /^xai-/,
    url: 'https://api.x.ai/v1/chat/completions',
    modelsUrl: 'https://api.x.ai/v1/models',
    pickModels: pickByName(/^grok-/, /imagine|image|video|voice|audio/),
  },
  // The keys of these two have no special start: the visitor chooses the company.
  mistral: {
    ...DEFAULTS,
    name: 'Mistral',
    url: 'https://api.mistral.ai/v1/chat/completions',
    modelsUrl: 'https://api.mistral.ai/v1/models',
    tokensName: 'max_tokens',
    pickModels: (list) => list
      .filter((model) => model.capabilities?.completion_chat && !model.deprecation)
      .map((model) => ({ id: model.id, label: withImageNote(model.id, model.capabilities.vision) })),
  },
  deepseek: {
    ...DEFAULTS,
    name: 'DeepSeek',
    url: 'https://api.deepseek.com/chat/completions',
    modelsUrl: 'https://api.deepseek.com/models',
    analysis: { thinking: { type: 'disabled' } }, // the thinking takes too much time
    read: { thinking: { type: 'disabled' } },
    tokensName: 'max_tokens',
    hasSchema: false,
    pickModels: pickByName(/^deepseek-/),
  },
};

// Job:     find the company of a key.
// Takes:   apiKey -> the key, chosen -> the company from the list of the page (optional)
// Returns: the id of the company, or undefined if we cannot know it
// The start of the key is stronger than the choice: a wrong click must not send
// a key to another company.
function findCompany(apiKey, chosen) {
  const known = Object.keys(COMPANIES).find((id) => COMPANIES[id].keyStart?.test(apiKey));
  if (known) return known;
  return typeof chosen === 'string' && Object.hasOwn(COMPANIES, chosen) ? chosen : undefined;
}

// ---------- EXPORT ----------
export { COMPANIES, findCompany };

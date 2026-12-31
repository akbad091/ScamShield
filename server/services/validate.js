// ============================================================
//  validate.js is the guard of the project.
//  It checks two things:
//    1. the message from the user   -> validateMessage
//    2. the answer from the AI      -> validateResult
// ============================================================

// ---------- CONSTANTS (values that do not change) ----------

// The message can have 2000 characters, not more.
const MAX_LENGTH = 2000; // same limit as the design's counter
// The text of a file can be longer. The browser compresses it to this size.
// Why 6000? It is about 2500 tokens. The free Groq limit is 8000 tokens per minute.
const MAX_FILE_LENGTH = 6000; // same limit in public/js/app.js

// The images. The browser makes them small and sends them as JPEG (see public/js/fileImage.js).
const MAX_IMAGES = 2;             // one image is about 2000 tokens
const MAX_IMAGE_LENGTH = 1400000; // characters of base64: about 1 MB
// "/9j/" = the first bytes of a real JPEG, written in base64.
// We do not accept an http address: our server must not make the AI open a link.
const JPEG_PATTERN = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/;

// This is an array (a list). Only these 3 levels are OK.
const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH'];

// The types of warning signs.
const CATEGORIES = ['urgency', 'link', 'sensitive', 'reward', 'other'];

// This is an object. Each level has [smallest score, biggest score].
// Example: SCORE_RANGES['HIGH'] gives [67, 100].
// The score must agree with the level.
const SCORE_RANGES = { LOW: [0, 33], MEDIUM: [34, 66], HIGH: [67, 100] };

// ---------- isImageList ----------
// Returns: true if this is a list of 1 or 2 correct images
// Used in: validateMessage
const isImageList = (images) =>
  Array.isArray(images) &&
  images.length >= 1 &&
  images.length <= MAX_IMAGES &&
  images.every((image) => typeof image === 'string' && image.length <= MAX_IMAGE_LENGTH && JPEG_PATTERN.test(image));

// ---------- FUNCTION 1: validateMessage ----------
// Job:     check the user's message before we send it to the AI.
// Takes:   body -> an object like { message: "..." }
//          or { message: "...", source: "file" } for the text of a file
//          or { images: ["data:image/jpeg..."] } for a photo. Then the message is optional.
// Returns: { error: "..." }    if there is a problem
//          { message: "...", isFile: true or false, images: [...] }  if everything is good
// Used in: server/routes/analyze.js
function validateMessage(body) {
  // Door 0: Are there images? Then they must be correct.
  const hasImages = body?.images !== undefined;
  if (hasImages && !isImageList(body.images)) {
    return { error: 'This image cannot be used. Please try another photo.' };
  }
  const images = hasImages ? body.images : [];

  // Door 1: Is there no body? OR is the message not a text (string)?
  // With an image, no message is OK.
  const rawMessage = body?.message ?? (hasImages ? '' : undefined);
  if (typeof rawMessage !== 'string') {
    return { error: 'Please provide a message to analyze.' }; // return = give this back and stop here
  }

  // trim() removes the spaces at the start and at the end.
  const message = rawMessage.trim();

  // Door 2: Is the text empty?
  if (!message && !hasImages) return { error: 'Please paste a message first.' };

  // Door 3: Is the text too long?
  const isFile = body.source === 'file';
  const limit = isFile ? MAX_FILE_LENGTH : MAX_LENGTH;
  if (message.length > limit) {
    // ${...} puts the value inside the text.
    return { error: `The message is too long (maximum ${limit} characters).` };
  }

  // The message is good. { message } is the same as { message: message }.
  return { message, isFile, images };
}

// ---------- FUNCTION 2: cleanText ----------
// Job:     clean a text and cut it if it is too long.
// Takes:   value -> the text
//          max   -> how many characters we keep
// Returns: a text (string), always
// Example: cleanText("  hello world  ", 5) gives "hello"
function cleanText(value, max) {
  if (typeof value !== 'string') return ''; // Not a text? Give back an empty text.
  return value.trim().slice(0, max);        // slice(0, max) keeps only the first characters.
}

// ---------- FUNCTION 3: validateResult ----------
// Job:     check the AI answer. The AI can make mistakes.
// Takes:   data -> the object from the AI
// Returns: a clean object  if the answer is good
//          null            if the answer is bad (null = nothing)
// Used in: server/services/aiService.js
function validateResult(data) {
  // --- PART A: Does the answer have the right shape? ---

  // We need data, and it must be an object.
  if (!data || typeof data !== 'object') return null;

  // includes() asks: is this value in the list?
  // Example: the AI says "SAFE". It is not in RISK_LEVELS, so we return null.
  if (!RISK_LEVELS.includes(data.riskLevel)) return null;

  // Warning signs and recommendations must be arrays (lists).
  if (!Array.isArray(data.warningSigns) || !Array.isArray(data.recommendations)) return null;

  // --- PART B: Clean the texts ---

  const headline = cleanText(data.headline, 80);  // the title: 80 characters or less
  const summary = cleanText(data.summary, 600);   // the summary: 600 characters or less

  // --- PART C: Fix the score ---

  // Is the score a real number? "high" is not a number, so we return null.
  if (!Number.isFinite(data.riskScore)) return null;

  // Take two values from the array in one line.
  // Example: for HIGH, min is 67 and max is 100.
  const [min, max] = SCORE_RANGES[data.riskLevel];

  // Read this line from the inside to the outside:
  //   1. Math.round(...)     makes a whole number: 90.6 -> 91
  //   2. Math.max(min, ...)  if the score is too small, use min
  //   3. Math.min(max, ...)  if the score is too big, use max
  // Example: level HIGH with score 5 -> 67
  const riskScore = Math.min(max, Math.max(min, Math.round(data.riskScore)));

  // --- PART D: Clean the warning signs ---

  const warningSigns = data.warningSigns
    // map() goes to each sign and makes a new clean sign.
    .map((sign) => ({
      // question ? if yes : if no
      // Do we know this category? Yes: keep it. No: use 'other'.
      // The ?. means: if sign is empty, do not crash.
      category: CATEGORIES.includes(sign?.category) ? sign.category : 'other',
      title: cleanText(sign?.title, 80),
      description: cleanText(sign?.description, 400),
    }))
    // filter() keeps only the signs with a title AND a description.
    .filter((sign) => sign.title && sign.description)
    // Keep the first 8 signs.
    .slice(0, 8);

  // --- PART E: Clean the recommendations (the advice) ---

  const recommendations = data.recommendations
    .map((item) => cleanText(item, 300)) // clean each advice
    .filter(Boolean)                     // remove the empty texts
    .slice(0, 6);                        // keep the first 6

  // --- PART F: Last checks ---

  // No title, OR no summary, OR no advice? The answer is bad.
  if (!headline || !summary || recommendations.length === 0) return null;

  // The level is MEDIUM or HIGH, but there is no reason? The answer is bad.
  if (data.riskLevel !== 'LOW' && warningSigns.length === 0) return null;

  // Everything is good. Give back a new clean object.
  return {
    riskLevel: data.riskLevel,
    riskScore,
    headline,
    summary,
    warningSigns,
    recommendations,
  };
}

// ---------- EXPORT ----------
// Now other files can import and use these things.
export { MAX_LENGTH, RISK_LEVELS, CATEGORIES, validateMessage, validateResult };
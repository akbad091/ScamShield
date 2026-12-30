const MAX_LENGTH = 2000; // same limit as the design's counter
const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH'];
const CATEGORIES = ['urgency', 'link', 'sensitive', 'reward', 'other'];
// The score must agree with the level, so the meter can never contradict the badge.
const SCORE_RANGES = { LOW: [0, 33], MEDIUM: [34, 66], HIGH: [67, 100] };

function validateMessage(body) {
  if (!body || typeof body.message !== 'string') {
    return { error: 'Please provide a message to analyze.' };
  }
  const message = body.message.trim();
  if (!message) return { error: 'Please paste a message first.' };
  if (message.length > MAX_LENGTH) {
    return { error: `The message is too long (maximum ${MAX_LENGTH} characters).` };
  }
  return { message };
}

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

// Returns a clean copy of the AI answer, or null if it cannot be trusted.
function validateResult(data) {
  if (!data || typeof data !== 'object') return null;
  if (!RISK_LEVELS.includes(data.riskLevel)) return null;
  if (!Array.isArray(data.warningSigns) || !Array.isArray(data.recommendations)) return null;

  const headline = cleanText(data.headline, 80);
  const summary = cleanText(data.summary, 600);
  if (!Number.isFinite(data.riskScore)) return null;
  const [min, max] = SCORE_RANGES[data.riskLevel];
  const riskScore = Math.min(max, Math.max(min, Math.round(data.riskScore)));
  const warningSigns = data.warningSigns
    .map((sign) => ({
      category: CATEGORIES.includes(sign?.category) ? sign.category : 'other',
      title: cleanText(sign?.title, 80),
      description: cleanText(sign?.description, 400),
    }))
    .filter((sign) => sign.title && sign.description)
    .slice(0, 8);
  const recommendations = data.recommendations
    .map((item) => cleanText(item, 300))
    .filter(Boolean)
    .slice(0, 6);

  if (!headline || !summary || recommendations.length === 0) return null;
  // A HIGH or MEDIUM rating without any reason is not acceptable.
  if (data.riskLevel !== 'LOW' && warningSigns.length === 0) return null;

  return {
    riskLevel: data.riskLevel,
    riskScore,
    headline,
    summary,
    warningSigns,
    recommendations,
  };
}

module.exports = { MAX_LENGTH, RISK_LEVELS, CATEGORIES, validateMessage, validateResult };

// ============================================================
//  compressText.js makes a long text short, for the AI.
//  A zip cannot help here: the AI must read normal text. So we compress
//  the CONTENT. We remove what repeats and keep the suspicious parts.
//  The steps:
//    1. cut the text in small pieces             -> splitPieces
//    2. remove repeated pieces and page numbers  -> removeRepeats
//    3. give points to each piece                -> scorePieces
//    4. keep the best pieces, in the same order  -> keepBest
//  A removed part becomes [...]
// ============================================================

const GAP = '[...]';
const MAX_PIECE = 300;  // a longer line is cut in smaller pieces
const EDGE_LENGTH = 500; // we always keep the start (who writes?) and the end (signature)
const EDGE_POINTS = 100;

const PAGE_NUMBER = /^(?:page\s*)?\d+(?:\s*(?:of|\/|sur|de)\s*\d+)?$/i;

// What scammers write about, in English, French and Arabic: [points, pattern]
const SIGNALS = [
  // Links
  [4, /https?:\/\/|www\.|\b[\w-]+\.(?:com|net|org|info|xyz|top|site|shop|online|click|link|ma|fr|ly)\b/i],
  // Secrets and accounts
  [3, /password|passcode|\b(?:pin|cvv|otp|code|card|bank|account|login)\b|verif|confirm|mot de passe|carte|banque|bancaire|compte|identifiant|كلمة|رمز|بطاق|بنك|حساب|تأكيد|تحقق/i],
  // Money
  [3, /[$€£]|\b(?:pay|paid|payment|fees?|transfer|refund|invoice|tax|usd|eur|euros?|dollars?|mad|dhs?|dirhams?)\b|bitcoin|crypto|gift card|\bpa(?:yez|yer|iement)|\bfrais\b|virement|rembours|facture|درهم|دفع|تحويل|رسوم|مبلغ/i],
  // Pressure
  [2, /urgent|immediate|\b(?:now|today|hurry|within|expires?|deadline)\b|suspend|blocked|locked|arrest|police|imm[ée]diat|aujourd|d[ée]lai|bloqu|عاجل|فور|اليوم|إيقاف|توقيف|الآن/i],
  // Prizes and offers
  [2, /\b(?:won|win|winner|prize|reward|lottery|inherit\w*|free|gift)\b|gagn|cadeau|gratuit|loterie|h[ée]ritage|ربح|جائزة|هدية|مجان/i],
  // Contact: an email or a phone number
  [1, /\S@\S|whatsapp|telegram|\+?\d[\d .-]{7,}\d/i],
];

// ---------- STEP 1 ----------
// One piece = one line. A long line becomes sentences, and a long sentence is cut.
function splitPieces(text) {
  return text
    .split('\n')
    .flatMap((line) => (line.length > MAX_PIECE ? line.split(/(?<=[.!?؟;])\s+/) : [line]))
    .flatMap((piece) => piece.match(new RegExp(`.{1,${MAX_PIECE}}`, 'gu')) ?? [])
    .map((piece) => piece.trim())
    .filter(Boolean);
}

// ---------- STEP 2 ----------
// Example: the name of the company at the top of each page. We keep the first one.
function removeRepeats(pieces) {
  const unique = new Map(); // a Map keeps the order
  for (const piece of pieces) {
    const key = piece.toLowerCase();
    if (!PAGE_NUMBER.test(piece) && !unique.has(key)) unique.set(key, piece);
  }
  return [...unique.values()];
}

// ---------- STEP 3 ----------
// Returns: a list of points, one number for each piece
function scorePieces(pieces) {
  const signals = pieces.map((piece) =>
    SIGNALS.reduce((points, [value, pattern]) => points + (pattern.test(piece) ? value : 0), 0)
  );
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  let position = 0;
  return pieces.map((piece, i) => {
    const isEdge = position < EDGE_LENGTH || position + piece.length > total - EDGE_LENGTH;
    position += piece.length;
    // The line before and the line after a suspicious line explain it: 1 point more.
    const isNeighbour = signals[i - 1] > 0 || signals[i + 1] > 0;
    return signals[i] + (isNeighbour ? 1 : 0) + (isEdge ? EDGE_POINTS : 0);
  });
}

// ---------- STEP 4 ----------
// Take the pieces with the most points until the text is full.
function keepBest(pieces, max) {
  const scores = scorePieces(pieces);
  const order = pieces.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
  const kept = new Set();
  let room = max - GAP.length - 1;
  for (const i of order) {
    const cost = pieces[i].length + GAP.length + 2; // the piece, maybe a gap, two new lines
    if (cost > room) continue;
    room -= cost;
    kept.add(i);
  }

  // Write them in the order of the file, with [...] where something is missing.
  const lines = [];
  let previous = -1;
  for (const i of [...kept].sort((a, b) => a - b)) {
    if (i !== previous + 1) lines.push(GAP);
    lines.push(pieces[i]);
    previous = i;
  }
  if (previous !== pieces.length - 1) lines.push(GAP);
  return lines.join('\n');
}

// ---------- compressText (the main function) ----------
// Takes:   text -> the text of the file, max -> the biggest result, in characters
// Returns: the same text if it is short, or a shorter text
export function compressText(text, max) {
  if (text.length <= max) return text;
  const pieces = removeRepeats(splitPieces(text));
  const withoutRepeats = pieces.join('\n');
  return withoutRepeats.length <= max ? withoutRepeats : keepBest(pieces, max);
}

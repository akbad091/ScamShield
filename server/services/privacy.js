// ============================================================
//  privacy.js hides private details in a text.
//  It has two functions:
//    1. redact      -> hide links, emails and long numbers (for the history)
//    2. hideContact -> hide emails and long numbers, but keep the links (for Gemini)
// ============================================================

// A link starts with http://, https:// or www.
// The code between / and / is a regex: a pattern to find text.
//   g = find all of them, i = big and small letters are the same
const LINK = /\b(?:https?:\/\/|www\.)\S+/gi;

const hideEmailsAndNumbers = (text) => text
  // Emails: text @ text . text
  .replace(/\S+@\S+\.\S+/g, '[email]')
  // Long numbers, for example a phone or a card number: 6 characters or more.
  .replace(/\+?\d[\d ().-]{4,}\d/g, '[number]');

// ---------- FUNCTION 1: redact ----------
// Why:     we ask the AI not to repeat private details, but it can make a mistake.
// Example: redact("Mail a@b.com") gives "Mail [email]"
// Used in: server/db/index.js
const redact = (text) => hideEmailsAndNumbers(text.replace(LINK, '[link]'));

// ---------- FUNCTION 2: hideContact ----------
// Why:     the free version of Gemini can use our text to improve Google products.
//          The links stay, because the AI needs them to find a scam.
// How:     we change only the text between the links.
// Used in: server/services/aiService.js
function hideContact(text) {
  const links = text.match(LINK) ?? [];
  return text
    .split(LINK)
    .map((part, i) => hideEmailsAndNumbers(part) + hideEmailInLink(links[i] ?? ''))
    .join('');
}

// A link can have the email of the reader after "=": http://a.example/?user=me@mail.com
// An @ in another place stays: http://bank.com@bad.example is a known trick.
const hideEmailInLink = (link) => link.replace(/=[^=&@%\s]+(?:@|%40)[^&\s]+/gi, '=[email]');

// ---------- EXPORT ----------
export { redact, hideContact };

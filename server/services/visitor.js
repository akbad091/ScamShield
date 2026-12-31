// ============================================================
//  visitor.js gives each browser its own secret id.
//  There are no accounts. The id only says: "this is the same browser".
//  It has three functions:
//    1. isVisitorId      -> does this id have the correct shape?
//    2. readVisitorId    -> read the id from the cookie
//    3. ensureVisitorId  -> read the id, or make a new one, and send the cookie
// ============================================================

import { randomUUID } from 'node:crypto';

const COOKIE_NAME = 'visitor_id';
const COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000; // 1 year in milliseconds

// The shape of a random UUID (version 4): 8-4-4-4-12 characters, 0 to 9 and a to f.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// ---------- FUNCTION 1: isVisitorId ----------
// Returns: true if the value is a correct id, false if not
// Used in: this file and server/db/index.js
const isVisitorId = (value) => typeof value === 'string' && UUID_PATTERN.test(value);

// ---------- FUNCTION 2: readVisitorId ----------
// Job:     find our cookie in the request.
// Returns: the id, or null if there is no cookie or if it has a bad shape
// The browser sends all cookies in one text: "theme=dark; visitor_id=..."
// The user can change a cookie, so we always check it.
// Used in: this file and server/routes/history.js
function readVisitorId(req) {
  const prefix = `${COOKIE_NAME}=`;
  const cookies = (req.headers.cookie ?? '').split(';').map((cookie) => cookie.trim());
  const value = cookies.find((cookie) => cookie.startsWith(prefix))?.slice(prefix.length);
  return isVisitorId(value) ? value : null;
}

// ---------- FUNCTION 3: ensureVisitorId ----------
// Job:     keep the id of this browser, or make a new one.
// Returns: the id, always correct
// The settings of the cookie:
//   httpOnly = JavaScript in the page cannot read it
//   sameSite = other websites cannot use it to delete or save for the user
//   secure   = send it only on HTTPS. req.secure is true online and false on
//              http://localhost. It needs "trust proxy" in server.js.
//   path     = "/" is the default: the whole website
// Used in: server/routes/analyze.js
function ensureVisitorId(req, res) {
  const visitorId = readVisitorId(req) ?? randomUUID();
  res.cookie(COOKIE_NAME, visitorId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: COOKIE_MAX_AGE_MS,
  });
  return visitorId;
}

// ---------- EXPORT ----------
export { isVisitorId, readVisitorId, ensureVisitorId };

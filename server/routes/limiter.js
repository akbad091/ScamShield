// ============================================================
//  limiter.js stops a visitor who sends too many requests.
//  Used in: analyze.js and models.js. Each route has its own counter.
// ============================================================

import { rateLimit } from 'express-rate-limit';

// 10 requests per minute per IP protects the free API quota.
// An IP is the internet address of the user.
export const createLimiter = () =>
  rateLimit({
    windowMs: 60 * 1000,        // the time: 60 seconds x 1000 = 1 minute in milliseconds
    limit: 10,                  // 10 requests in this time, not more
    standardHeaders: 'draft-8', // tell the browser how many requests are left
    legacyHeaders: false,       // do not send the old type of headers
    message: { error: 'Too many requests. Please wait a minute and try again.' },
  });

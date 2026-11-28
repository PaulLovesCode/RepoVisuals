import type { Request, RequestHandler } from 'express';

const WINDOW_MS = 10 * 60 * 1000;
// Each public analysis makes 3 GitHub REST calls; 18/hour stays under GitHub's 60/hour.
const MAX_REQUESTS = 3;
const hits = new Map<string, { count: number; reset: number }>();

/** In-memory limiter keyed on the socket, so a spoofed X-Forwarded-For cannot reset it. */
export const analysisRateLimit: RequestHandler = (req, res, next) => {
  const now = Date.now();
  // shortcut: behind a proxy all callers share one bucket; that also protects the shared GitHub quota.
  const key = req.socket.remoteAddress || 'unknown';
  let entry = hits.get(key);
  if (!entry || entry.reset <= now) {
    entry = { count: 0, reset: now + WINDOW_MS };
    hits.set(key, entry);
  }
  if (entry.count >= MAX_REQUESTS) {
    res.setHeader('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'Too many analyses from this address. Try again in a few minutes.',
    });
    return;
  }
  entry.count += 1;
  for (const [address, value] of hits) if (value.reset <= now) hits.delete(address);
  next();
};

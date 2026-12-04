/**
 * Fixed-window in-memory rate limiting. Good enough for one server process;
 * with several instances each gets its own counters, so a shared store would
 * be needed before horizontal scaling.
 */
class RateLimiter {
  constructor() {
    this.hits = new Map()
  }

  hit(key, max, windowMs) {
    const now = Date.now()
    const entry = this.hits.get(key)
    if (!entry || entry.resetAt <= now) {
      const fresh = { count: 1, resetAt: now + windowMs }
      this.hits.set(key, fresh)
      return { allowed: true, remaining: max - 1, resetAt: fresh.resetAt }
    }
    entry.count += 1
    return { allowed: entry.count <= max, remaining: Math.max(0, max - entry.count), resetAt: entry.resetAt }
  }

  middleware(scope, max, windowMs) {
    return (req, res, next) => {
      const result = this.hit(`${scope}:${req.ip}`, max, windowMs)
      res.set('RateLimit-Remaining', String(result.remaining))
      if (!result.allowed) {
        const retryAfter = Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))
        res.set('Retry-After', String(retryAfter))
        return res.status(429).json({ error: 'Too many requests, try again later' })
      }
      return next()
    }
  }

  /** Drops expired windows so the map cannot grow without bound. */
  prune() {
    const now = Date.now()
    for (const [key, entry] of this.hits) {
      if (entry.resetAt <= now) this.hits.delete(key)
    }
  }
}

module.exports = { RateLimiter }

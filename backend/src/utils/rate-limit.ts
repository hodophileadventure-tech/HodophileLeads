import { Request, Response, NextFunction } from 'express';

// Railway's edge overwrites X-Real-IP, while X-Forwarded-For can carry values the caller made up.
export const clientIp = (req: Request): string => String(req.headers['x-real-ip'] || req.ip);

type Entry = { count: number; resetAt: number };

// Counters are kept in memory, which is enough while the CRM runs as one instance.
class WindowCounter {
  private entries = new Map<string, Entry>();
  constructor(private readonly windowMs: number) {}

  get(key: string, now = Date.now()): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry && entry.resetAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  hit(key: string, now = Date.now()): Entry {
    if (this.entries.size > 10_000) {
      for (const [k, e] of this.entries) if (e.resetAt <= now) this.entries.delete(k);
    }
    const entry = this.get(key, now) || { count: 0, resetAt: now + this.windowMs };
    entry.count += 1;
    this.entries.set(key, entry);
    return entry;
  }

  clear(key?: string) {
    if (key === undefined) this.entries.clear();
    else this.entries.delete(key);
  }
}

export const rateLimit = (options: { windowMs: number; max: number; message: string }) => {
  const counter = new WindowCounter(options.windowMs);
  return (req: Request, res: Response, next: NextFunction) => {
    const entry = counter.hit(clientIp(req));
    if (entry.count > options.max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - Date.now()) / 1000)));
      return res.status(429).json({ message: options.message });
    }
    next();
  };
};

const LOCK_MS = 15 * 60 * 1000;
const MAX_EMAIL_FAILURES = 5;
// Higher than the email limit because a whole office can share one IP address.
const MAX_IP_FAILURES = 20;
const failures = new WindowCounter(LOCK_MS);

export const loginGuard = {
  secondsLocked(email: string, ip: string): number {
    const now = Date.now();
    const locks = [
      { entry: failures.get(`email:${email}`, now), max: MAX_EMAIL_FAILURES },
      { entry: failures.get(`ip:${ip}`, now), max: MAX_IP_FAILURES }
    ].filter(({ entry, max }) => entry && entry.count >= max);
    return locks.length ? Math.max(...locks.map(({ entry }) => Math.ceil((entry!.resetAt - now) / 1000))) : 0;
  },
  fail(email: string, ip: string) {
    const now = Date.now();
    const entry = failures.hit(`email:${email}`, now);
    if (entry.count === MAX_EMAIL_FAILURES) entry.resetAt = now + LOCK_MS;
    failures.hit(`ip:${ip}`, now);
  },
  succeed(email: string) {
    failures.clear(`email:${email}`);
  },
  reset() {
    failures.clear();
  }
};

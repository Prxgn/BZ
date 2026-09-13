// Brute-force throttle for credential endpoints.
//
// Deliberately in-memory: on Vercel each instance keeps its own counters, so
// this slows an attacker rather than stopping one outright across a fleet.
// That's the honest tradeoff — a shared store (Redis/Postgres) is the real fix
// and is worth doing before this is exposed to a wide audience. Even so, an
// unthrottled login is the single easiest way into an app holding a store's
// money, so a local limiter is strictly better than nothing.

interface Bucket {
  count: number;
  firstAt: number;
  blockedUntil: number;
}

const buckets = new Map<string, Bucket>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const BLOCK_MS = 15 * 60 * 1000;
const MAX_KEYS = 10_000;

function sweep(now: number) {
  if (buckets.size < MAX_KEYS) return;
  for (const [k, b] of buckets) {
    if (now > b.blockedUntil && now - b.firstAt > WINDOW_MS) buckets.delete(k);
  }
}

export interface RateResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

export function checkRate(key: string): RateResult {
  const now = Date.now();
  sweep(now);

  const b = buckets.get(key);
  if (!b) return { allowed: true, retryAfterSeconds: 0, remaining: MAX_ATTEMPTS - 1 };

  if (now < b.blockedUntil) {
    return { allowed: false, retryAfterSeconds: Math.ceil((b.blockedUntil - now) / 1000), remaining: 0 };
  }
  if (now - b.firstAt > WINDOW_MS) {
    buckets.delete(key);
    return { allowed: true, retryAfterSeconds: 0, remaining: MAX_ATTEMPTS - 1 };
  }
  return { allowed: true, retryAfterSeconds: 0, remaining: Math.max(0, MAX_ATTEMPTS - b.count) };
}

export function recordFailure(key: string): RateResult {
  const now = Date.now();
  const b = buckets.get(key);

  if (!b || now - b.firstAt > WINDOW_MS) {
    buckets.set(key, { count: 1, firstAt: now, blockedUntil: 0 });
    return { allowed: true, retryAfterSeconds: 0, remaining: MAX_ATTEMPTS - 1 };
  }

  b.count++;
  if (b.count >= MAX_ATTEMPTS) {
    b.blockedUntil = now + BLOCK_MS;
    return { allowed: false, retryAfterSeconds: Math.ceil(BLOCK_MS / 1000), remaining: 0 };
  }
  return { allowed: true, retryAfterSeconds: 0, remaining: MAX_ATTEMPTS - b.count };
}

export function recordSuccess(key: string) {
  buckets.delete(key);
}

// Behind Vercel the socket address is the proxy, so the forwarded header is
// the only real client signal available.
export function clientKey(request: Request, suffix = ""): string {
  const fwd = request.headers.get("x-forwarded-for") || "";
  const ip = fwd.split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown";
  return `${ip}${suffix ? `:${suffix}` : ""}`;
}

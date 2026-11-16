/**
 * A token bucket, used to cap how fast the server talks to SponsorBlock.
 *
 * `capacity` is the burst, `refillPerMs` the steady rate (1 token per second is
 * `1 / 1000`). `now` is injectable so the behaviour is testable without waiting.
 *
 * This is a per-process budget: several backend replicas would each get one.
 * That is deliberate — the cache is what actually bounds upstream traffic, and
 * one replica per household is the deployment this is written for.
 */
export class TokenBucket {
  private tokens: number;
  private updatedAt: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerMs: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = capacity;
    this.updatedAt = now();
  }

  /** Take one token if one is available; refill first based on elapsed time. */
  tryTake(): boolean {
    const now = this.now();
    const elapsed = Math.max(0, now - this.updatedAt);
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerMs);
    this.updatedAt = now;

    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  /** Tokens currently available, after refilling. Diagnostic only. */
  available(): number {
    const now = this.now();
    const elapsed = Math.max(0, now - this.updatedAt);
    return Math.min(this.capacity, this.tokens + elapsed * this.refillPerMs);
  }
}

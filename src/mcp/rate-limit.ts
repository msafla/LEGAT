import { RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_MS } from '../shared/limits';

export class AdapterLimiter {
  private readonly calls: number[] = [];
  check(): void {
    const now = Date.now();
    while (this.calls[0] && this.calls[0] <= now - RATE_LIMIT_WINDOW_MS) this.calls.shift();
    if (this.calls.length >= RATE_LIMIT_MAX_REQUESTS) throw new Error('rate_limited');
    this.calls.push(now);
  }
}

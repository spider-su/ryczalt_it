/** Shared cooldown across invoice and authentication requests in this app process. */
export class KsefRateLimitError extends Error {
  constructor(readonly retryAt: number) {
    super("KSeF: limit zapytań. Spróbuj ponownie po " + new Date(retryAt).toLocaleString("pl-PL", {timeZone:"Europe/Warsaw", dateStyle:"short", timeStyle:"medium"}));
    this.name = "KsefRateLimitError";
  }
}
let blockedUntil = 0;
export function restoreKsefCooldown(retryAt: number): void {
  if (Number.isFinite(retryAt)) blockedUntil = Math.max(blockedUntil, retryAt);
}
export function assertKsefAvailable(now = Date.now()): void {
  if (blockedUntil > now) throw new KsefRateLimitError(blockedUntil);
}
export function registerKsefRateLimit(header: string | null, now = Date.now()): KsefRateLimitError {
  const parsed = header && /^\d+$/.test(header) ? now + Number(header) * 1000
    : header ? Date.parse(header) : NaN;
  blockedUntil = Math.max(blockedUntil, Number.isFinite(parsed) && parsed > now ? parsed : now + 60_000);
  return new KsefRateLimitError(blockedUntil);
}
export function findKsefRateLimit(reason: unknown): KsefRateLimitError | undefined {
  const seen = new Set<unknown>();
  while (reason instanceof Error && !seen.has(reason)) {
    if (reason instanceof KsefRateLimitError) return reason;
    seen.add(reason);
    reason = reason.cause;
  }
  return undefined;
}
export function rethrowKsefRateLimit(reason: unknown): void {
  const rateLimit = findKsefRateLimit(reason);
  if (rateLimit) throw rateLimit;
}

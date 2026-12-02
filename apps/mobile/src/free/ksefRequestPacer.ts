/** Non-blocking, process-wide pacing for history imports. Quotas may be lower
 * for a particular taxpayer; server Retry-After always takes precedence. */
export type KsefRequestKind = "metadata" | "xml";
export const KSEF_REQUEST_INTERVAL_MS = { metadata: 185_000, xml: 60_000 } as const;
const next: Record<KsefRequestKind, number> = {metadata:0,xml:0};
export async function paceKsefRequest(kind: KsefRequestKind,
  now = Date.now, sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)),
): Promise<void> {
  const start = Math.max(now(), next[kind]);
  next[kind] = start + KSEF_REQUEST_INTERVAL_MS[kind];
  const delay = start - now();
  if (delay > 0) await sleep(delay);
}

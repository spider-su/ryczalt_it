import { rethrowKsefRateLimit } from "./ksefRateLimit";
import { readInvoiceLedger } from "./jsonInvoiceLedger";
import { synchronizeKsefMonth } from "./synchronizeKsefMonth";
import { needsBuyerIdentity } from "./invoiceLedger";
import { loadCorrectionLinks } from "./correctionLinks";
import { projectEffectiveInvoices } from "./effectiveInvoices";

/** A successful checkpoint, not a nonempty invoice list, determines coverage. */
export function monthsToSynchronize(
  coverage: Readonly<Record<string, string>>,
  currentMonth: string,
  refreshMonths: readonly string[] = [],
): string[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(currentMonth) || currentMonth < "2026-01")
    throw new Error("Unsupported synchronization period");
  const year = Number(currentMonth.slice(0, 4));
  const month = Number(currentMonth.slice(5, 7));
  const previous = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
  const months: string[] = [];
  const refresh = new Set(refreshMonths);
  for (let y = 2026; y <= year; y++) {
    for (let m = 1; m <= (y === year ? month : 12); m++) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      if (!coverage[key] || key === currentMonth || key === previous || refresh.has(key)) months.push(key);
    }
  }
  return months;
}

export const HISTORICAL_MONTH_DELAY_MS = 60_000;
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
let active = false;
export async function synchronizeKsefHistory(
  nip: string,
  onProgress?: (current: number, total: number, month: string) => void,
  delay: (ms: number) => Promise<void> = wait,
  onWaiting?: (month: string) => void,
  onMonthComplete?: () => Promise<void>,
): Promise<void> {
  if (active) throw new Error("Synchronization already in progress");
  active = true;
  try {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const ledger = await readInvoiceLedger(nip);
    const unresolved = new Set(projectEffectiveInvoices(ledger.invoices, await loadCorrectionLinks(nip))
      .unresolved.map(issue => issue.ksefId));
    const legacy = ledger.invoices.filter(i => (i.direction === "received" && !i.sellerNip) || needsBuyerIdentity(i) ||
        (i.kind === "correction" && (!i.correctionMetadataChecked || unresolved.has(i.ksefId))))
      .map(i => i.issueDate.slice(0, 7));
    const months = monthsToSynchronize(ledger.synchronizedMonths ?? {}, currentMonth, legacy).reverse();
    const failures: string[] = [];
    const session: { accessToken?: string; paced?: boolean } = {};
    for (let index = 0; index < months.length; index++) {
      const target = months[index];
      if (!target) throw new Error("Missing synchronization period");
      if (target !== currentMonth) {
        onWaiting?.(target);
        await delay(HISTORICAL_MONTH_DELAY_MS);
        // A historical run can span many minutes; do not reuse an old access token across months.
        delete session.accessToken;
      }
      session.paced = target !== currentMonth;
      onProgress?.(index + 1, months.length, target);
      try { await synchronizeKsefMonth(nip, target, session); await onMonthComplete?.(); }
      catch (reason) { rethrowKsefRateLimit(reason); delete session.accessToken; failures.push(`${target}: ${reason instanceof Error ? reason.message : String(reason)}`); }
    }
    if (failures.length) throw new Error(`Nie ukończono ${failures.length} miesięcy. ${failures.slice(0, 3).join(" | ")}`);
  } finally { active = false; }
}

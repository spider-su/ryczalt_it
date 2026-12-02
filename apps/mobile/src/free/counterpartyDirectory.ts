import type { EffectiveInvoice } from "./effectiveInvoices";
import type { InvoiceDirection } from "./invoiceLedger";

export type CounterpartyCurrencyTotals = {
  currency: string;
  invoiceCount: number;
  netMinor: string;
  grossMinor: string;
  averageGrossMinor: string;
};

/** Lifetime means local KSeF history from January 2026, not all historical trading.
 * Effective invoices already contain all linked correction deltas once. Never
 * add different currencies together or silently convert them to PLN. */
export function counterpartyCurrencyTotals(
  invoices: readonly EffectiveInvoice[],
): CounterpartyCurrencyTotals[] {
  const totals = new Map<string, { invoiceCount: number; net: bigint; gross: bigint }>();
  for (const invoice of invoices) {
    if (invoice.issueDate < "2026-01-01") continue;
    const current = totals.get(invoice.currency) ?? { invoiceCount: 0, net: 0n, gross: 0n };
    current.invoiceCount += 1;
    current.net += BigInt(invoice.netMinor);
    current.gross += BigInt(invoice.grossMinor);
    totals.set(invoice.currency, current);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => (a === "PLN" ? -1 : b === "PLN" ? 1 : a.localeCompare(b)))
    .map(([currency, totals]) => ({
      currency,
      invoiceCount: totals.invoiceCount,
      netMinor: totals.net.toString(),
      grossMinor: totals.gross.toString(),
      // Round to the nearest grosz, ties away from zero.
      averageGrossMinor: (totals.gross < 0n
        ? -((-totals.gross + BigInt(totals.invoiceCount) / 2n) / BigInt(totals.invoiceCount))
        : (totals.gross + BigInt(totals.invoiceCount) / 2n) / BigInt(totals.invoiceCount)).toString(),
    }));
}

export type LocalCounterparty = {
  id: string;
  nip?: string;
  name?: string;
  invoices: EffectiveInvoice[];
};

export function invoiceCounterparty(invoice: EffectiveInvoice) {
  const { direction, ksefId } = invoice;
  const nip = direction === "issued" ? invoice.buyerNip : invoice.sellerNip;
  const name = direction === "issued" ? invoice.buyerName : invoice.sellerName;
  if (!nip && !name) return null;
  return { id: nip ? `nip:${nip}` : `invoice:${ksefId}`, direction, name, nip };
}

/** Use a NIP to link records. Equal display names alone are not evidence of identity. */
export function localCounterparties(
  invoices: readonly EffectiveInvoice[],
  direction: InvoiceDirection,
): LocalCounterparty[] {
  const groups = new Map<string, LocalCounterparty>();
  const ordered = [...invoices].sort(
    (a, b) =>
      b.issueDate.localeCompare(a.issueDate) ||
      b.ksefId.localeCompare(a.ksefId),
  );
  for (const invoice of ordered) {
    if (invoice.direction !== direction) continue;
    const party = invoiceCounterparty(invoice);
    if (!party) continue;
    const { id, nip, name } = party;
    const group = groups.get(id) ?? { id, nip, name, invoices: [] };
    group.name ??= name;
    group.invoices.push(invoice);
    groups.set(id, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      (a.name ?? a.nip ?? "").localeCompare(b.name ?? b.nip ?? "", "pl") ||
      a.id.localeCompare(b.id),
  );
}

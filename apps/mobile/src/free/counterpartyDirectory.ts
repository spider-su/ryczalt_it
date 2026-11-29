import type { EffectiveInvoice } from "./effectiveInvoices";
import type { InvoiceDirection } from "./invoiceLedger";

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

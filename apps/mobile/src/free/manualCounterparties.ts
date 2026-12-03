import type { KsefInvoice } from "./invoiceLedger";
import type { ManualInvoice } from "./manualInvoices";
export type ManualCounterparty = { name: string; vatId: string };
const key = (id: string) => id.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^PL(?=\d{10}$)/, "");
/** Reuse counterparties by tax identity, not company name; never modify invoice snapshots. */
export function manualCounterparties(ksef: readonly KsefInvoice[], manual: readonly ManualInvoice[]): ManualCounterparty[] {
  const parties = new Map<string, ManualCounterparty>();
  function add(name?: string, vatId?: string) {
    if (!name?.trim() || !vatId?.trim() || !key(vatId)) return;
    parties.set(key(vatId), {name: name.trim(), vatId: vatId.trim()});
  }
  for (const invoice of [...ksef].sort((a,b)=>a.issueDate.localeCompare(b.issueDate))) {
    if (invoice.direction === "issued") add(invoice.buyerName, invoice.buyerNip);
    else add(invoice.sellerName, invoice.sellerNip);
  }
  for (const invoice of [...manual].sort((a,b)=>a.taxDate.localeCompare(b.taxDate))) add(invoice.supplier, invoice.vatId);
  return [...parties.values()].sort((a,b)=>a.name.localeCompare(b.name,"pl") || a.vatId.localeCompare(b.vatId));
}
export function searchManualCounterparties(parties: readonly ManualCounterparty[], query: string) {
  const q=query.trim().toLocaleLowerCase("pl");
  return parties.filter(p=>!q || p.name.toLocaleLowerCase("pl").includes(q) || p.vatId.toLocaleLowerCase("pl").includes(q) || (key(q).length>0 && key(p.vatId).includes(key(q))));
}

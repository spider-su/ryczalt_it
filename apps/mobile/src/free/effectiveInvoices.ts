import type { KsefInvoice } from "./invoiceLedger";

/** A single visible invoice with all linked signed FA(3) corrections applied.
 * Its KSeF document sources remain immutable; this is a derived projection. */
export type EffectiveInvoice = KsefInvoice & {
  sourceKsefIds: string[];
  lastDocumentKsefId: string;
  lastCorrectionDate?: string;
  correctionCount: number;
  financialCorrection: boolean;
};
export type CorrectionProjection = {
  invoices: EffectiveInvoice[];
  unresolved: { ksefId: string; reason: string }[];
};
const add = (a: string, b: string): string => (BigInt(a) + BigInt(b)).toString();
export const hasCorrectionAmounts = (doc: KsefInvoice) =>
  [doc.netMinor, doc.vatMinor, doc.grossMinor, doc.vatPlnMinor ?? "0"].some(value => BigInt(value) !== 0n);

/** Resolve corrections by the official corrected KSeF ID (not the human invoice
 * number), including several corrections of one invoice and corrections of corrections.
 * An ambiguous reference or missing original is deliberately blocked.
 * Amounts are signed deltas, NOT replacement totals or separate invoices. */
export function projectEffectiveInvoices(source: readonly KsefInvoice[], links: Readonly<Record<string, string>> = {}): CorrectionProjection {
  const enriched = source.map(invoice => invoice.kind === "correction" && !invoice.correctionOf && links[invoice.ksefId]
    ? { ...invoice, correctionOf: links[invoice.ksefId], correctionAmountMode: "delta" as const }
    : invoice);
  const documents = new Map<string, KsefInvoice>();
  const errors = new Map<string, string>();
  const duplicates = new Set<string>();
  for (const invoice of enriched) {
    if (documents.has(invoice.ksefId)) {
      errors.set(invoice.ksefId, "Powielony identyfikator KSeF");
      duplicates.add(invoice.ksefId);
    }
    documents.set(invoice.ksefId, invoice);
  }
  const children = new Map<string, KsefInvoice[]>();
  for (const doc of documents.values()) {
    if (doc.kind !== "correction" || duplicates.has(doc.ksefId)) continue;
    if (doc.correctionOf && links[doc.ksefId] && doc.correctionOf !== links[doc.ksefId]) {
      errors.set(doc.ksefId, "Sprzeczne powiązania korekty KSeF");
      continue;
    }
    if (!doc.correctionOf || doc.correctionAmountMode !== "delta") {
      errors.set(doc.ksefId, "Korekta nie ma jednoznacznego powiązania lub trybu kwot");
      continue;
    }
    const parent = documents.get(doc.correctionOf);
    if (!parent || duplicates.has(parent.ksefId)) {
      errors.set(doc.ksefId, "Nie pobrano faktury korygowanej z KSeF");
      continue;
    }
    if (parent.ksefId === doc.ksefId ||
        (doc.correctedIssueDate && doc.correctedIssueDate !== parent.issueDate) ||
        (doc.correctedSaleDate && doc.correctedInvoiceNumber && parent.invoiceNumber &&
          doc.correctedInvoiceNumber !== parent.invoiceNumber) ||
        (doc.direction === "received" && doc.sellerNip && parent.sellerNip && doc.sellerNip !== parent.sellerNip) ||
        parent.taxpayerNip !== doc.taxpayerNip || parent.direction !== doc.direction ||
        parent.currency !== doc.currency) {
      errors.set(doc.ksefId, "Niezgodna tożsamość lub waluta faktury korygowanej");
      continue;
    }
    const list = children.get(parent.ksefId) ?? [];
    list.push(doc);
    children.set(parent.ksefId, list);
  }
  const roots = Array.from(documents.values()).filter(d => d.kind !== "correction" && !duplicates.has(d.ksefId));
  const grouped: EffectiveInvoice[] = [];
  const applied = new Set<string>();
  for (const root of roots) {
    const ids = [root.ksefId];
    let last = root;
    let net = root.netMinor;
    let vat = root.vatMinor;
    let gross = root.grossMinor;
    let vatPln = root.vatPlnMinor;
    let correctedSaleDate: string | undefined;
    const visited = new Set<string>([root.ksefId]);
    const depth = new Map([[root.ksefId, 0]]);
    let invalid = false;
    const pending = [root];
    const corrections: KsefInvoice[] = [];
    // Several corrections can refer directly to the same original; each
    // adjustment counts once. Corrections can also refer to earlier corrections.
    while (pending.length) {
      const parent = pending.shift()!;
      for (const correction of children.get(parent.ksefId) ?? []) {
        if (visited.has(correction.ksefId) || correction.issueDate < parent.issueDate) {
          errors.set(correction.ksefId, "Cykliczna lub chronologicznie nieprawidłowa korekta");
          invalid = true;
          continue;
        }
        visited.add(correction.ksefId);
        depth.set(correction.ksefId, (depth.get(parent.ksefId) ?? 0) + 1);
        corrections.push(correction);
        pending.push(correction);
      }
    }
    corrections.sort((a, b) => a.issueDate.localeCompare(b.issueDate) ||
      ((depth.get(a.ksefId) ?? 0) - (depth.get(b.ksefId) ?? 0)) || a.ksefId.localeCompare(b.ksefId));
    for (const correction of corrections) {
      ids.push(correction.ksefId);
      applied.add(correction.ksefId);
      net = add(net, correction.netMinor);
      vat = add(vat, correction.vatMinor);
      gross = add(gross, correction.grossMinor);
      if (correction.vatPlnMinor !== undefined)
        vatPln = vatPln === undefined ? undefined : add(vatPln, correction.vatPlnMinor);
      else if (correction.vatMinor !== "0") vatPln = undefined;
      correctedSaleDate = correction.correctedSaleDate ?? correctedSaleDate;
      last = correction;
    }
    if (invalid) {
      errors.set(root.ksefId, "Faktura wymaga weryfikacji łańcucha korekt");
      continue;
    }
    grouped.push({
      ...root, netMinor: net, vatMinor: vat, grossMinor: gross, vatPlnMinor: vatPln,
      ...(correctedSaleDate ? { saleDate: correctedSaleDate } : {}),
      sourceKsefIds: ids, lastDocumentKsefId: last.ksefId,
      ...(last !== root ? {lastCorrectionDate: last.issueDate}:{}),
      correctionCount: ids.length - 1,
      financialCorrection: corrections.some(hasCorrectionAmounts),
    });
  }
  for (const doc of source) {
    if (doc.kind === "correction" && !applied.has(doc.ksefId) && !errors.has(doc.ksefId))
      errors.set(doc.ksefId, "Korekta bez kompletnego łańcucha do faktury pierwotnej");
  }
  return {
    invoices: grouped.sort((a,b)=>a.issueDate.localeCompare(b.issueDate)||a.ksefId.localeCompare(b.ksefId)),
    unresolved: [...errors].map(([ksefId,reason])=>({ksefId,reason})),
  };
}

/** Sales use the effective sale date, not the issuance/correction date. Purchases retain issue-month grouping. */
export function invoiceDisplayMonth(invoice: EffectiveInvoice): string {
  return (invoice.direction === "issued" ? invoice.saleDate ?? invoice.issueDate : invoice.issueDate).slice(0, 7);
}

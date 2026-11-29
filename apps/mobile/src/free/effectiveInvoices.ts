import type { KsefInvoice } from "./invoiceLedger";

/** A single visible invoice with all linked signed FA(3) corrections applied.
 * Its KSeF document sources remain immutable; this is a derived projection. */
export type EffectiveInvoice = KsefInvoice & {
  sourceKsefIds: string[];
  lastDocumentKsefId: string;
  lastCorrectionDate?: string;
  correctionCount: number;
};
export type CorrectionProjection = {
  invoices: EffectiveInvoice[];
  unresolved: { ksefId: string; reason: string }[];
};
const add = (a: string, b: string): string => (BigInt(a) + BigInt(b)).toString();

/** Resolve corrections by the official corrected KSeF ID (not the human invoice
 * number), including chains where a correction corrects a prior correction.
 * A branched/ambiguous chain or missing original is deliberately blocked.
 * Amounts are signed deltas, NOT replacement totals or separate invoices. */
export function projectEffectiveInvoices(source: readonly KsefInvoice[], links: Readonly<Record<string, string>> = {}): CorrectionProjection {
  const enriched = source.map(invoice => invoice.kind === "correction" && !invoice.correctionOf && links[invoice.ksefId]
    ? { ...invoice, correctionOf: links[invoice.ksefId], correctionAmountMode: "delta" as const }
    : invoice);
  const documents = new Map<string, KsefInvoice>();
  const errors = new Map<string, string>();
  for (const invoice of enriched) {
    if (documents.has(invoice.ksefId)) errors.set(invoice.ksefId, "Powielony identyfikator KSeF");
    documents.set(invoice.ksefId, invoice);
  }
  const children = new Map<string, KsefInvoice[]>();
  for (const doc of enriched) {
    if (doc.kind !== "correction") continue;
    if (!doc.correctionOf || doc.correctionAmountMode !== "delta") {
      errors.set(doc.ksefId, "Korekta nie ma jednoznacznego powiązania lub trybu kwot");
      continue;
    }
    const parent = documents.get(doc.correctionOf);
    if (!parent) {
      errors.set(doc.ksefId, "Nie pobrano faktury korygowanej z KSeF");
      continue;
    }
    if (parent.ksefId === doc.ksefId || parent.kind !== "correction" && parent.kind !== "standard" ||
        parent.taxpayerNip !== doc.taxpayerNip || parent.direction !== doc.direction ||
        parent.currency !== doc.currency) {
      errors.set(doc.ksefId, "Niezgodna tożsamość lub waluta faktury korygowanej");
      continue;
    }
    const list = children.get(parent.ksefId) ?? [];
    list.push(doc);
    children.set(parent.ksefId, list);
  }
  const roots = enriched.filter(d => d.kind !== "correction");
  const grouped: EffectiveInvoice[] = [];
  const applied = new Set<string>();
  for (const root of roots) {
    const ids = [root.ksefId];
    let last = root;
    let net = root.netMinor;
    let vat = root.vatMinor;
    let gross = root.grossMinor;
    let vatPln = root.vatPlnMinor;
    const visited = new Set<string>([root.ksefId]);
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
        corrections.push(correction);
        pending.push(correction);
      }
    }
    corrections.sort((a,b)=>a.issueDate.localeCompare(b.issueDate)||a.ksefId.localeCompare(b.ksefId));
    for (const correction of corrections) {
      if ((vatPln === undefined) !== (correction.vatPlnMinor === undefined)) {
        errors.set(correction.ksefId, "Niezgodne dane VAT w PLN w łańcuchu korekt");
        invalid = true;
        continue;
      }
      ids.push(correction.ksefId);
      applied.add(correction.ksefId);
      net = add(net, correction.netMinor);
      vat = add(vat, correction.vatMinor);
      gross = add(gross, correction.grossMinor);
      if (vatPln !== undefined && correction.vatPlnMinor !== undefined)
        vatPln = add(vatPln, correction.vatPlnMinor);
      last = correction;
    }
    if (invalid) {
      errors.set(root.ksefId, "Faktura wymaga weryfikacji łańcucha korekt");
      continue;
    }
    grouped.push({
      ...root, netMinor: net, vatMinor: vat, grossMinor: gross, vatPlnMinor: vatPln,
      sourceKsefIds: ids, lastDocumentKsefId: last.ksefId,
      ...(last !== root ? {lastCorrectionDate: last.issueDate}:{}),
      correctionCount: ids.length - 1,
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

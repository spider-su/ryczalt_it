import { manualAmounts, potentialDuplicate, manualDirection } from "./manualInvoices";
import { hasCorrectionAmounts, projectEffectiveInvoices } from "./effectiveInvoices";
import type { KsefInvoice, InvoiceLedger } from "./invoiceLedger";
import type { InvoiceReview } from "./monthlyInvoiceReview";
import { resolveInvoicePln } from "./invoicePlnAmounts";
import { vatCategory, type SupplierVatRules } from "./purchaseVatRules";

const FIRST = "2026-01";
const monthOf = (date: string) => date.slice(0, 7);

/** A previously saved aggregate is not a verified conversion of its original source. */
export function sourceReview(doc: KsefInvoice, review: InvoiceReview | undefined, hasFinancialCorrection: boolean) {
  if (!review || !hasFinancialCorrection || (doc.currency !== "PLN" &&
      (review.sourceAmounts || review.approvedThroughKsefId === doc.ksefId)))
    return review;
  const { ksefId, direction, accountingMonth, vatAccountingMonth } = review;
  return { ksefId, direction, accountingMonth, vatAccountingMonth };
}

type TaxMonthEntries = { revenue: bigint; outputVat: bigint; inputVat: bigint };

/** Project document deltas separately from the effective invoice presented in the UI.
 * FA(3) TypKorekty describes VAT only. A cross-month PIT period needs independent evidence.
 */
export function ksefTaxEntries(
  ledger: InvoiceLedger, target: string, reviews: Readonly<Record<string, InvoiceReview>>,
  rules: SupplierVatRules, links: Readonly<Record<string, string>>,
) {
  const source = ledger.invoices.filter(doc => doc.issueDate >= "2026-01-01");
  const docs = new Map(source.map(doc => [doc.ksefId, doc]));
  const projection = projectEffectiveInvoices(source, links);
  const missing: string[] = [];
  const provisional: string[] = [];
  const months = new Map<string, TaxMonthEntries>();
  const bucket = (month: string) => {
    const current = months.get(month) ?? { revenue: 0n, outputVat: 0n, inputVat: 0n };
    months.set(month, current);
    return current;
  };
  for (const { ksefId, reason } of projection.unresolved) {
    // A late unresolved correction may still affect an earlier original.
    const seen = new Set<string>();
    let doc = docs.get(ksefId);
    let earliest = doc ? monthOf(doc.saleDate ?? doc.issueDate) : FIRST;
    while (doc && !seen.has(doc.ksefId)) {
      seen.add(doc.ksefId);
      for (const date of [doc.issueDate, doc.saleDate, doc.correctedSaleDate, doc.correctedIssueDate,
        reviews[doc.ksefId]?.accountingMonth, reviews[doc.ksefId]?.vatAccountingMonth]) {
        if (date && monthOf(date) < earliest) earliest = monthOf(date);
      }
      if (doc.kind !== "correction") break;
      const parent: KsefInvoice | undefined = docs.get(doc.correctionOf ?? links[doc.ksefId] ?? "");
      if (!parent && !doc.correctedIssueDate) earliest = FIRST;
      doc = parent;
    }
    if (earliest <= target) missing.push(`Korekta KSeF ${ksefId}: ${reason}`);
  }
  for (const effective of projection.invoices) {
    const root = docs.get(effective.ksefId)!;
    const corrections = effective.sourceKsefIds.slice(1).map(id => docs.get(id)!);
    const financial = effective.financialCorrection;
    const rootReview = sourceReview(root, reviews[root.ksefId], financial);
    // Match the backend's sale-date accounting and verified non-financial date correction.
    const dateCorrection = [...corrections].reverse().find(doc => doc.correctedSaleDate);
    const correctedDate = dateCorrection ? effective.saleDate : undefined;
    const rootMonth = monthOf(correctedDate ?? rootReview?.accountingMonth ?? root.saleDate ?? root.issueDate);
    const rootVatMonth = rootReview?.vatAccountingMonth ?? rootMonth;
    if (dateCorrection && root.currency !== "PLN" && rootReview?.accountingMonth !== rootMonth &&
        [rootMonth, monthOf(root.saleDate ?? root.issueDate)].some(month => month <= target)) {
      provisional.push(`Korekta KSeF ${dateCorrection.ksefId}: potwierdź datę i przeliczenie PLN faktury pierwotnej.`);
    }
    const vehicle = vatCategory(root, rules) === "vehicle";
    const automaticVat = new Map<string, bigint>();
    for (const doc of [root, ...corrections]) {
      const isCorrection = doc !== root;
      if (isCorrection && !hasCorrectionAmounts(doc)) continue;
      const review = isCorrection ? reviews[doc.ksefId] : rootReview;
      const issuedMonth = monthOf(doc.issueDate);
      const pitMonth = isCorrection ? review?.accountingMonth ?? issuedMonth : rootMonth;
      const vatMonth = isCorrection ? review?.vatAccountingMonth ??
        (doc.correctionTiming === "1" ? rootVatMonth : issuedMonth) : rootVatMonth;
      const earliest = [pitMonth, vatMonth, ...(isCorrection ? [rootMonth, rootVatMonth] : [])].sort()[0]!;
      if (earliest > target) continue;
      if (isCorrection && doc.direction === "issued" && !review && issuedMonth !== rootMonth && doc.netMinor !== "0")
        provisional.push(`Korekta KSeF ${doc.ksefId}: szacunkowy miesiąc PIT ${pitMonth}. Sprawdź okres rozliczenia.`);
      if (isCorrection && !review?.vatAccountingMonth && doc.correctionTiming !== "1" &&
          doc.correctionTiming !== "2" && (doc.correctionTiming === "3" || issuedMonth !== rootVatMonth) &&
          (doc.vatMinor !== "0" || Boolean(doc.vatPlnMinor && doc.vatPlnMinor !== "0")))
        provisional.push(`Korekta KSeF ${doc.ksefId}: szacunkowy miesiąc VAT ${vatMonth}. Sprawdź okres rozliczenia.`);
      const supported = doc.kind === "correction" ? { ...doc, correctionAmountMode: "delta" as const,
        sellerNip: root.sellerNip, serviceDescription: root.serviceDescription } : doc;
      const amounts = resolveInvoicePln(supported, review, rules);
      if (!amounts) {
        if (pitMonth <= target || vatMonth <= target)
          missing.push(`Uzupełnij kwoty PLN faktury KSeF ${doc.ksefId} (${doc.currency}) w zakładce Faktury.`);
        continue;
      }
      if (pitMonth < FIRST || vatMonth < FIRST) {
        missing.push(`Faktura KSeF ${doc.ksefId}: okres rozliczenia przed styczniem 2026.`);
        continue;
      }
      if (doc.direction === "issued") {
        bucket(pitMonth).revenue += amounts.net;
        bucket(vatMonth).outputVat += amounts.vat;
      } else if (financial && (isCorrection ? doc.currency === "PLN" || review?.deductibleVatMinor === undefined : review?.deductibleVatMinor === undefined)) {
        automaticVat.set(vatMonth, (automaticVat.get(vatMonth) ?? 0n) + amounts.vat);
      } else {
        bucket(vatMonth).inputVat += amounts.deductibleVat;
      }
    }
    for (const [month, vat] of automaticVat)
      bucket(month).inputVat += vehicle ? vat < 0n ? -((-vat + 1n) / 2n) : (vat + 1n) / 2n : vat;
  }
  for(const invoice of ledger.manualInvoices??[]) {
    if(invoice.month>target)continue;
    if(potentialDuplicate(invoice,ledger.invoices)){missing.push("Możliwy duplikat faktury spoza KSeF: "+invoice.number);continue;}
    const amount=manualAmounts(invoice);
    if(manualDirection(invoice)==="issued")bucket(invoice.month).revenue+=amount.net;
     bucket(invoice.month).outputVat+=amount.output;
    bucket(invoice.month).inputVat+=amount.input;
  }
  return { months, missing, provisional };
}

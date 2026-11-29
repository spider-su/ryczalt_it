import type { KsefInvoice } from "./invoiceLedger";
import type { InvoiceReview } from "./monthlyInvoiceReview";
import { vatCategory, type SupplierVatRules } from "./purchaseVatRules";

export type PlnInvoiceAmounts = { net: bigint; vat: bigint; deductibleVat: bigint };
/** Standard PLN invoices use immutable KSeF totals.
 * Corrections and FX invoices require verified PLN entries; a correction's
 * amounts are its DELTA, not the corrected full invoice total.
 */
export function resolveInvoicePln(
  invoice: KsefInvoice, review: InvoiceReview | undefined, rules: SupplierVatRules,
): PlnInvoiceAmounts | null {
  const ordinary = invoice.kind === "standard" && invoice.currency === "PLN";
  const exceptional = review?.bookedNetPlnMinor !== undefined &&
    review?.bookedVatPlnMinor !== undefined;
  if (!ordinary && !exceptional) return null;
  const net = exceptional ? BigInt(review.bookedNetPlnMinor!) : BigInt(invoice.netMinor);
  const vat = exceptional ? BigInt(review.bookedVatPlnMinor!) : BigInt(invoice.vatMinor);
  if (ordinary && (net < 0n || vat < 0n)) return null;
  if (invoice.direction === "issued") return { net, vat, deductibleVat: 0n };
  const declared = review?.deductibleVatMinor;
  if (declared !== undefined) {
    const value = BigInt(declared);
    if ((vat >= 0n && (value < 0n || value > vat)) ||
        (vat < 0n && (value > 0n || value < vat))) return null;
    return { net, vat, deductibleVat: value };
  }
  const deductibleVat = vatCategory(invoice, rules) === "vehicle"
    ? (vat < 0n ? -((-vat + 1n) / 2n) : (vat + 1n) / 2n) : vat;
  return { net, vat, deductibleVat };
}

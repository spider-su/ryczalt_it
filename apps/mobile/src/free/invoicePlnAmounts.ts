import type { KsefInvoice } from "./invoiceLedger";
import type { InvoiceReview } from "./monthlyInvoiceReview";
import { vatCategory, type SupplierVatRules } from "./purchaseVatRules";

export type PlnInvoiceAmounts = { net: bigint; vat: bigint; deductibleVat: bigint };
/** Correction PLN amounts are signed deltas from KSeF. FX requires verified PLN inputs. */
export function resolveInvoicePln(
  invoice: KsefInvoice, review: InvoiceReview | undefined, rules: SupplierVatRules,
): PlnInvoiceAmounts | null {
  const plnCorrection = invoice.kind === "correction" && invoice.correctionAmountMode === "delta" && invoice.currency === "PLN";
  const zeroCorrection = invoice.kind === "correction" && invoice.correctionAmountMode === "delta" &&
    invoice.netMinor === "0" && invoice.vatMinor === "0" && invoice.grossMinor === "0" &&
    (invoice.vatPlnMinor === undefined || invoice.vatPlnMinor === "0");
  const ordinary = invoice.kind === "standard" && invoice.currency === "PLN";
  const exceptional = !plnCorrection && !zeroCorrection && review?.bookedNetPlnMinor !== undefined &&
    review?.bookedVatPlnMinor !== undefined;
  if (!ordinary && !exceptional && !plnCorrection && !zeroCorrection) return null;
  const net = exceptional ? BigInt(review.bookedNetPlnMinor!) : BigInt(invoice.netMinor);
  const vat = exceptional
    ? BigInt(invoice.kind === "correction" && invoice.vatPlnMinor !== undefined ? invoice.vatPlnMinor : review.bookedVatPlnMinor!)
    : BigInt(invoice.vatMinor);
  if (ordinary && (net < 0n || vat < 0n)) return null;
  if (invoice.direction === "issued") return { net, vat, deductibleVat: 0n };
  const declared = plnCorrection || zeroCorrection ? undefined : review?.deductibleVatMinor;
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

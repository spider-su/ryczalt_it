import type { KsefInvoice } from "./invoiceLedger";

/** Local counterpart of backend counterparty VAT deduction rules.
 * Supplier rules are scoped to taxpayer NIP; invoice-level saved reviews take precedence.
 */
export type PurchaseVatCategory = "vehicle" | "general";
export type SupplierVatRule = {
  supplierNip: string;
  supplierName: string;
  category: PurchaseVatCategory;
};
export type SupplierVatRules = Record<string, SupplierVatRule>;

const VEHICLE = /(?:\\b(?:paliw[oa]|benzyn[ay]|diesel|olej nap[eę]dowy|lpg|tankowanie|stacja paliw|samoch[oó]d|pojazd|opon[ay]|wulkanizacj[ae]|serwis samochod|naprawa samochod|myjni[ae]|cz[eę][sś]ci samochod|autocasco|parking)\\b)/i;

/** Half up at the grosz level, matching BigDecimal HALF_UP for nonnegative VAT. */
export function deductiblePurchaseVat(invoice: KsefInvoice, rules: SupplierVatRules,
  explicitVatMinor?: string): bigint {
  if (invoice.direction !== "received" || invoice.kind !== "standard" || invoice.currency !== "PLN")
    throw new Error("Unsupported VAT invoice");
  const vat = BigInt(invoice.vatMinor);
  if (vat < 0n) throw new Error("Negative purchase VAT requires a correction");
  if (explicitVatMinor !== undefined) {
    if (!/^\\d+$/.test(explicitVatMinor)) throw new Error("Invalid VAT override");
    const override = BigInt(explicitVatMinor);
    if (override > vat) throw new Error("VAT override exceeds invoice VAT");
    return override;
  }
  const supplier = invoice.sellerNip ? rules[invoice.sellerNip] : undefined;
  const vehicleService = VEHICLE.test(invoice.serviceDescription ?? "");
  const category: PurchaseVatCategory = vehicleService ? "vehicle" : supplier?.category ?? "general";
  return category === "vehicle" ? (vat + 1n) / 2n : vat;
}
export function vatCategory(invoice: KsefInvoice, rules: SupplierVatRules): PurchaseVatCategory {
  return VEHICLE.test(invoice.serviceDescription ?? "") ? "vehicle"
    : invoice.sellerNip && rules[invoice.sellerNip]?.category === "vehicle" ? "vehicle" : "general";
}
export function validateSupplierRule(rule: SupplierVatRule): void {
  if (!/^\\d{10}$/.test(rule.supplierNip) || !rule.supplierName.trim() || rule.supplierName.length > 200 ||
      !["vehicle", "general"].includes(rule.category))
    throw new Error("Invalid supplier VAT rule");
}

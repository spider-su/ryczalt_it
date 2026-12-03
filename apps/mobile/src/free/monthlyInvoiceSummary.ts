import { manualAmounts, potentialDuplicate, manualDirection } from "./manualInvoices";
import type { InvoiceLedger, KsefInvoice } from "./invoiceLedger";
import { projectEffectiveInvoices, invoiceDisplayMonth } from "./effectiveInvoices";

export type MonthlyInvoiceSummary = {
  month: string;
  issuedCount: number;
  receivedCount: number;
  unclassifiedCount: number;
  foreignCurrencyCount: number;
  issuedNetPlnMinor: string | null;
  issuedVatPlnMinor: string | null;
  receivedNetPlnMinor: string | null;
  receivedVatPlnMinor: string | null;
  issuedGrossPlnMinor: string | null;
  receivedGrossPlnMinor: string | null;
};

/**
 * Invoice totals are not tax liabilities. Amounts remain unavailable when
 * foreign-currency invoices are present; FX must be independently verified.
 * Signed corrections are merged into one effective invoice and never counted twice.
 */
export function summarizeKsefMonth(ledger: InvoiceLedger, month: string, links: Readonly<Record<string, string>> = {}): MonthlyInvoiceSummary {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Invalid month");
  const projection = projectEffectiveInvoices(ledger.invoices, links);
  const invoices = projection.invoices.filter((invoice) => invoiceDisplayMonth(invoice) === month);
  const issued = invoices.filter((invoice) => invoice.direction === "issued");
  const received = invoices.filter((invoice) => invoice.direction === "received");
  const sum = (items: KsefInvoice[], field: "netMinor" | "vatMinor" | "grossMinor"): string | null =>
    projection.unresolved.length || items.some((invoice) => invoice.currency !== "PLN") ? null :
      items.reduce((total, invoice) => total + BigInt(invoice[field]), 0n).toString();
  const manual=(ledger.manualInvoices??[]).filter(i=>i.month===month&&!potentialDuplicate(i,ledger.invoices));
  const sales=manual.filter(i=>manualDirection(i)==="issued");
  const purchases=manual.filter(i=>manualDirection(i)==="received");
  const salesNet=sales.reduce((total,i)=>total+manualAmounts(i).net,0n);
  const salesVat=sales.reduce((total,i)=>total+manualAmounts(i).output,0n);
  const addSales=(value:string|null,extra:bigint)=>value===null?null:(BigInt(value)+extra).toString();
  const costs=purchases.reduce((total,i)=>total+manualAmounts(i).net,0n);
  const addManual=(value:string|null)=>value===null?null:(BigInt(value)+costs).toString();
  return {
    month,
    issuedCount: issued.length+sales.length,
    receivedCount: received.length + purchases.length,
    unclassifiedCount: invoices.filter((invoice) => invoice.classification === "unclassified").length,
    foreignCurrencyCount: invoices.filter((invoice) => invoice.currency !== "PLN").length,
    issuedNetPlnMinor: addSales(sum(issued, "netMinor"),salesNet),
    issuedVatPlnMinor: addSales(sum(issued, "vatMinor"),salesVat),
    receivedNetPlnMinor: addManual(sum(received, "netMinor")),
    receivedVatPlnMinor: sum(received, "vatMinor"),
    issuedGrossPlnMinor: addSales(sum(issued, "grossMinor"),salesNet+salesVat),
    receivedGrossPlnMinor: addManual(sum(received, "grossMinor")),
  };
}

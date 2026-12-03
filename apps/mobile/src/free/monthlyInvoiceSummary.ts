import { manualAmounts, potentialDuplicate } from "./manualInvoices";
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
  const costs=manual.reduce((total,i)=>total+manualAmounts(i).net,0n);
  const addManual=(value:string|null)=>value===null?null:(BigInt(value)+costs).toString();
  return {
    month,
    issuedCount: issued.length,
    receivedCount: received.length + manual.length,
    unclassifiedCount: invoices.filter((invoice) => invoice.classification === "unclassified").length,
    foreignCurrencyCount: invoices.filter((invoice) => invoice.currency !== "PLN").length,
    issuedNetPlnMinor: sum(issued, "netMinor"),
    issuedVatPlnMinor: sum(issued, "vatMinor"),
    receivedNetPlnMinor: addManual(sum(received, "netMinor")),
    receivedVatPlnMinor: sum(received, "vatMinor"),
    issuedGrossPlnMinor: sum(issued, "grossMinor"),
    receivedGrossPlnMinor: addManual(sum(received, "grossMinor")),
  };
}

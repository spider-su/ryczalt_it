import type { ManualInvoice } from "./manualInvoices";
/**
 * Local-only accounting input contract. KSeF is the sole invoice provenance.
 * No manually created/imported invoices are accepted.
 */
export type InvoiceDirection = "issued" | "received";
export type InvoiceKind = "standard" | "correction" | "advance" | "final" | "other";
export type AccountingClassification = "unclassified" | "taxable" | "exempt" | "outside_scope";
export interface KsefInvoice {
  ksefId: string;
  invoiceNumber?: string;
  taxpayerNip: string;
  direction: InvoiceDirection;
  kind: InvoiceKind;
  issueDate: string;
  currency: string;
  grossMinor: string;
  netMinor: string;
  vatMinor: string;
  vatPlnMinor?: string;
  correctionOf?: string;
  saleDate?: string;
  sellerNip?: string;
  sellerName?: string;
  buyerNip?: string;
  buyerName?: string;
  /** The source was checked even when it did not provide a buyer identity. */
  buyerIdentityChecked?: true;
  serviceDescription?: string;
  /** FA(3) correction monetary fields represent signed changes to the referenced version. */
  correctionAmountMode?: "delta";
  correctionTiming?: "1" | "2" | "3";
  correctedIssueDate?: string;
  correctedInvoiceNumber?: string;
  correctionMetadataChecked?: true;
  correctedSaleDate?: string;
  classification: AccountingClassification;
  source: "ksef";
}
export interface InvoiceLedger {
  taxpayerNip: string;
  invoices: KsefInvoice[];
  /** Optional calculation-only overlay, never persisted by KSeF synchronization. */
  manualInvoices?: ManualInvoice[];
  lastSuccessfulSync?: string;
  synchronizedMonths?: Record<string, string>;
}
const MONEY = /^-?\d+$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
function validCalendarDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = [31, (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28,
    31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (daysInMonth[month - 1] ?? 0);
}
function validInvoice(invoice: KsefInvoice, nip: string): boolean {
  return invoice.source === "ksef" && invoice.taxpayerNip === nip &&
    /^\d{10}$/.test(nip) && Boolean(invoice.ksefId.trim()) &&
    validCalendarDate(invoice.issueDate) &&
    (invoice.saleDate === undefined || validCalendarDate(invoice.saleDate)) &&
    (invoice.sellerNip === undefined || /^\d{10}$/.test(invoice.sellerNip)) &&
    (invoice.sellerName === undefined || (invoice.sellerName.length > 0 && invoice.sellerName.length <= 200)) &&
    (invoice.buyerNip === undefined || (invoice.direction === "issued" &&
      typeof invoice.buyerNip === "string" && /^\d{10}$/.test(invoice.buyerNip))) &&
    (invoice.buyerName === undefined || (invoice.direction === "issued" &&
      typeof invoice.buyerName === "string" && invoice.buyerName.trim().length > 0 && invoice.buyerName.length <= 200)) &&
    (invoice.buyerIdentityChecked === undefined || (invoice.direction === "issued" && invoice.buyerIdentityChecked === true)) &&
    (invoice.serviceDescription === undefined || invoice.serviceDescription.length <= 1200) &&
    /^[A-Z]{3}$/.test(invoice.currency) &&
    MONEY.test(invoice.netMinor) && MONEY.test(invoice.vatMinor) && MONEY.test(invoice.grossMinor) &&
    (invoice.vatPlnMinor === undefined || MONEY.test(invoice.vatPlnMinor)) &&
    (invoice.correctionAmountMode === undefined || (invoice.kind === "correction" && invoice.correctionAmountMode === "delta")) &&
    (invoice.correctionTiming === undefined || (invoice.kind === "correction" && ["1", "2", "3"].includes(invoice.correctionTiming))) &&
    (invoice.correctedIssueDate === undefined || (invoice.kind === "correction" && validCalendarDate(invoice.correctedIssueDate))) &&
    (invoice.correctedInvoiceNumber === undefined || (invoice.kind === "correction" && typeof invoice.correctedInvoiceNumber === "string" &&
      invoice.correctedInvoiceNumber.trim().length > 0 && invoice.correctedInvoiceNumber.length <= 256)) &&
    (invoice.correctedSaleDate === undefined || (invoice.kind === "correction" && validCalendarDate(invoice.correctedSaleDate))) &&
    (invoice.correctionMetadataChecked === undefined || (invoice.kind === "correction" && invoice.correctionMetadataChecked === true)) &&
    ["issued", "received"].includes(invoice.direction) &&
    ["standard", "correction", "advance", "final", "other"].includes(invoice.kind) &&
    ["unclassified", "taxable", "exempt", "outside_scope"].includes(invoice.classification);
}
/** An atomic merge of a validated KSeF page, deduplicated by official ID. */
export function mergeKsefInvoices(ledger: InvoiceLedger, incoming: readonly KsefInvoice[]): InvoiceLedger {
  if (!/^\d{10}$/.test(ledger.taxpayerNip)) throw new Error("Invalid taxpayer context");
  if (incoming.some((invoice) => !validInvoice(invoice, ledger.taxpayerNip))) {
    throw new Error("Invalid KSeF invoice or taxpayer mismatch");
  }
  const merged = new Map<string, KsefInvoice>();
  for (const invoice of ledger.invoices) {
    if (!validInvoice(invoice, ledger.taxpayerNip)) throw new Error("Invalid stored invoice");
    merged.set(invoice.ksefId, invoice);
  }
  for (const invoice of incoming) {
    // KSeF invoices are immutable: once imported, never overwrite their content.
    // A correction is a separate document with its own KSeF identifier.
    const previous = merged.get(invoice.ksefId);
    if (previous) {
      const same = previous.taxpayerNip === invoice.taxpayerNip && previous.direction === invoice.direction &&
        previous.kind === invoice.kind && previous.issueDate === invoice.issueDate && previous.currency === invoice.currency &&
        previous.grossMinor === invoice.grossMinor && previous.netMinor === invoice.netMinor && previous.vatMinor === invoice.vatMinor &&
        previous.vatPlnMinor === invoice.vatPlnMinor && previous.source === invoice.source;
      if (!same) throw new Error("Conflicting immutable KSeF invoice");
      for (const key of ["saleDate", "sellerNip", "sellerName", "buyerNip", "buyerName", "serviceDescription",
        "correctionOf", "correctionAmountMode", "correctionTiming", "correctedIssueDate", "correctedInvoiceNumber", "correctedSaleDate"] as const) {
        if (previous[key] !== undefined && invoice[key] !== undefined && previous[key] !== invoice[key])
          throw new Error("Conflicting immutable KSeF metadata");
      }
      merged.set(invoice.ksefId, {
        ...previous,
        invoiceNumber: previous.invoiceNumber ?? invoice.invoiceNumber,
        saleDate: previous.saleDate ?? invoice.saleDate,
        sellerNip: previous.sellerNip ?? invoice.sellerNip,
        sellerName: previous.sellerName ?? invoice.sellerName,
        buyerNip: previous.buyerNip ?? invoice.buyerNip,
        buyerName: previous.buyerName ?? invoice.buyerName,
        buyerIdentityChecked: previous.buyerIdentityChecked ?? invoice.buyerIdentityChecked,
        serviceDescription: previous.serviceDescription ?? invoice.serviceDescription,
        correctionOf: previous.correctionOf ?? invoice.correctionOf,
        correctionAmountMode: previous.correctionAmountMode ?? invoice.correctionAmountMode,
        correctionTiming: previous.correctionTiming ?? invoice.correctionTiming,
        correctedIssueDate: previous.correctedIssueDate ?? invoice.correctedIssueDate,
        correctedInvoiceNumber: previous.correctedInvoiceNumber ?? invoice.correctedInvoiceNumber,
        correctedSaleDate: previous.correctedSaleDate ?? invoice.correctedSaleDate,
        correctionMetadataChecked: previous.correctionMetadataChecked ?? invoice.correctionMetadataChecked,
      });
    } else merged.set(invoice.ksefId, invoice);
  }
  return { ...ledger, invoices: [...merged.values()].sort((a, b) =>
    a.issueDate.localeCompare(b.issueDate) || a.ksefId.localeCompare(b.ksefId)) };
}

export function needsBuyerIdentity(invoice: KsefInvoice): boolean {
  return invoice.direction === "issued" && invoice.kind !== "correction" && !invoice.buyerIdentityChecked;
}

export type TaxReadiness = { ready: boolean; missing: string[] };
/** Never represent absent historical tax facts as zero. */
export function assessTaxReadiness(
  ledger: InvoiceLedger,
  month: string,
  facts: { openingVatMinor?: string; paidZusSocialMinor?: string; paidZusHealthMinor?: string; priorYearRevenueMinor?: string },
): TaxReadiness {
  const missing: string[] = [];
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) missing.push("Nieprawidłowy miesiąc");
  if (!ledger.synchronizedMonths?.[month]) missing.push("Brak synchronizacji KSeF dla tego miesiąca");
  if (ledger.invoices.some((i) => i.issueDate.startsWith(month) && i.classification === "unclassified"))
    missing.push("Niesklasyfikowane faktury");
  for (const [field, label] of [
    ["openingVatMinor", "Saldo początkowe VAT"],
    ["paidZusSocialMinor", "Zapłacone składki społeczne"],
    ["paidZusHealthMinor", "Zapłacona składka zdrowotna"],
    ["priorYearRevenueMinor", "Przychód poprzedniego roku"],
  ] as const) if (facts[field] === undefined || !MONEY.test(facts[field]))
    missing.push(label);
  if (ledger.invoices.some((i) => i.issueDate.startsWith(month) && i.currency !== "PLN"))
    missing.push("Zweryfikowany kurs walutowy");
  return { ready: missing.length === 0, missing };
}

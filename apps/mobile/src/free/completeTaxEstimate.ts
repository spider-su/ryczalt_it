/** Sequential backend-compatible monthly estimation starting 2026-01.
 * Only classified standard PLN invoices enter the tax engine. Use explicit
 * paid contributions when replaying periods that affect later calculations. */
import type { InvoiceLedger } from "./invoiceLedger";
import type { TaxSettings } from "./taxSettings";
import { settingsForMonth } from "./taxSettings";
import type { MonthlyTaxFacts } from "./monthlyTaxFacts";
import type { InvoiceReview } from "./monthlyInvoiceReview";
import { projectEffectiveInvoices } from "./effectiveInvoices";
import { calculateNativeMonth } from "./tax/monthly";
import { roundWholePln } from "./tax/ryczalt";
import { calculateZus, healthBand } from "./tax/zus";

export type CompleteTaxEstimate = {
  missing: string[];
  assumptions?: string[];
  pitPayablePln?: string;
  vatPayablePln?: string;
  vatCarryForwardPln?: string;
  zusPayableMinor?: string;
};
const YYYYMM = /^\d{4}-(0[1-9]|1[0-2])$/;
const amount = (v: string): bigint => BigInt(v);
export function monthsSince2026(target: string): string[] {
  if (!YYYYMM.test(target) || target < "2026-01" || target > "2099-12")
    throw Error("Invalid tax month");
  const months: string[] = [];
  for (let year = 2026; year <= Number(target.slice(0, 4)); year++)
    for (let m = 1; m <= 12; m++) {
      const key = `${year}-${String(m).padStart(2, "0")}`;
      if (key > target) break;
      months.push(key);
    }
  return months;
}
export function estimateCompleteTaxes(
  ledger: InvoiceLedger,
  settingsHistory: readonly TaxSettings[],
  target: string,
  factsByMonth: Readonly<Record<string, MonthlyTaxFacts | null>>,
  reviews: Readonly<Record<string, InvoiceReview>> = {},
  correctionLinks: Readonly<Record<string, string>> = {},
): CompleteTaxEstimate {
  if (!target.startsWith("2026-"))
    return {
      missing: ["Brak zweryfikowanych reguł podatkowych dla tego roku"],
    };
  const missing: string[] = [];
  const correctionProjection = projectEffectiveInvoices(ledger.invoices, correctionLinks);
  if (correctionProjection.unresolved.length) {
    return { missing: correctionProjection.unresolved.map(issue =>
      `Korekta KSeF ${issue.ksefId}: ${issue.reason}`) };
  }
  const assumptions: string[] = [];
  const today = new Date();
  const currentMonth = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2, "0")}`;
  const opening = settingsForMonth(settingsHistory, "2026-01");
  let vatCreditPln = opening
    ? roundWholePln(BigInt(opening.openingVatMinor))
    : 0n;
  let deductionCarryMinor = 0n;
  let ytdRevenue = 0n;
  let ytdPaidSocial = 0n;
  let taxYear = 2026;
  let result: ReturnType<typeof calculateNativeMonth> | null = null;
  for (const month of monthsSince2026(target)) {
    const settings = settingsForMonth(settingsHistory, month);
    if (!settings) {
      missing.push("Brak konfiguracji od " + month);
      break;
    }
    if (
      settings.jdgActive === undefined ||
      settings.qualifyingUop === undefined ||
      settings.voluntarySickness === undefined
    ) {
      missing.push(
        "Uzupełnij ustawienia ZUS obowiązujące od " + settings.effectiveFrom,
      );
      break;
    }
    if (!ledger.synchronizedMonths?.[month]) {
      missing.push("Brak pełnej synchronizacji KSeF za " + month);
      break;
    }
    const invoices = correctionProjection.invoices.filter(
      (i) =>
        (reviews[i.ksefId]?.accountingMonth ?? i.issueDate.slice(0, 7)) ===
        month,
    );
    if (invoices.some((i) => i.currency !== "PLN" || i.kind !== "standard")) {
      missing.push(
        "Faktury " + month + " wymagają kursu PLN lub rozliczenia korekt",
      );
      break;
    }
    if (
      invoices.some(
        (i) =>
          !reviews[i.ksefId] || reviews[i.ksefId]?.direction !== i.direction ||
          (i.correctionCount > 0 && reviews[i.ksefId]?.approvedThroughKsefId !== i.lastDocumentKsefId),
      )
    ) {
      missing.push("Zatwierdź księgowanie najnowszych wersji faktur KSeF za " + month);
      break;
    }
    if (
      invoices.some(
        (i) =>
          i.direction === "received" &&
          (!/^\d+$/.test(reviews[i.ksefId]?.deductibleVatMinor ?? "") ||
            BigInt(reviews[i.ksefId]?.deductibleVatMinor ?? "0") >
              BigInt(i.vatMinor)),
      )
    ) {
      missing.push("Zweryfikuj VAT do odliczenia z zakupów za " + month);
      break;
    }
    const income = invoices.filter((i) => i.direction === "issued");
    if (income.some((i) => amount(i.netMinor) < 0n)) {
      missing.push("Ujemny przychód wymaga korekty okresu " + month);
      break;
    }
    if (Number(month.slice(0, 4)) !== taxYear) {
      taxYear = Number(month.slice(0, 4));
      ytdRevenue = 0n;
      ytdPaidSocial = 0n;
    }
    const revenue = income.reduce((total, i) => total + amount(i.netMinor), 0n);
    ytdRevenue += revenue;
    const facts = factsByMonth[month];
    if (facts && facts.month !== month) {
      missing.push("Dane rozliczenia nie odpowiadają miesiącowi " + month);
      break;
    }
    const zusBase = {
      jdgActive: settings.jdgActive,
      qualifyingUop: settings.qualifyingUop,
      voluntarySickness: settings.voluntarySickness,
      zusRegime: "JDG" as const,
      ytdRyczaltRevenueMinor: ytdRevenue,
    };
    // Historical months before the current calendar month are assumed settled.
    // Infer standard contributions only if explicit payment data is absent;
    // never treat estimated amounts as verified payments.
    const historical = month < currentMonth;
    if (!facts && !historical && (invoices.length > 0 || settings.jdgActive)) {
      missing.push(
        "Uzupełnij zapłacone składki w " + month + " (wpisz 0, jeżeli brak)",
      );
      break;
    }
    const preliminaryBand = healthBand(
      ytdRevenue > ytdPaidSocial ? ytdRevenue - ytdPaidSocial : 0n,
    );
    const expectedZus = calculateZus({
      ...zusBase,
      explicitHealthBand: preliminaryBand,
    });
    const socialPaid = facts
      ? amount(facts.paidZusSocialMinor)
      : expectedZus.deductibleSocialMinor;
    ytdPaidSocial += socialPaid;
    const band = healthBand(
      ytdRevenue > ytdPaidSocial ? ytdRevenue - ytdPaidSocial : 0n,
    );
    const healthPaid = facts
      ? amount(facts.paidZusHealthMinor)
      : calculateZus({ ...zusBase, explicitHealthBand: band }).healthMinor;
    if (!facts && historical) {
      assumptions.push("Składki ZUS w " + month + " oszacowane jako opłacone według standardowego wymiaru.");
    }
    const outputVat = income.reduce(
      (total, i) => total + amount(i.vatMinor),
      0n,
    );
    const inputVat = invoices
      .filter((i) => i.direction === "received")
      .reduce(
        (total, i) => total + BigInt(reviews[i.ksefId]!.deductibleVatMinor!),
        0n,
      );
    // January uses the saved opening credit; subsequent months inherit calculated carry-forward.
    result = calculateNativeMonth({
      revenueByRate: [{ rateBasisPoints: 1200, revenueMinor: revenue }],
      zus: {
        ...zusBase,
        explicitHealthBand: band,
        socialContributionPaidMinor: socialPaid,
        healthContributionPaidMinor: healthPaid,
      },
      vat: {
        outputBeforeCorrections: outputVat,
        salesCorrections: 0n,
        deductibleInput: inputVat,
        adjustments: 0n,
        carryForward: vatCreditPln * 100n,
      },
      deductionCarryForward: deductionCarryMinor,
    });
    vatCreditPln = result.vat.carryForward;
    deductionCarryMinor = result.pit.deductionsCarryForwardMinor;
  }
  if (missing.length || !result) {
    const verifiedEmpty =
      Boolean(ledger.synchronizedMonths?.[target]) &&
      !correctionProjection.invoices.some(
        (invoice) =>
          (reviews[invoice.ksefId]?.accountingMonth ??
            invoice.issueDate.slice(0, 7)) === target,
      );
    return {
      missing: missing.length ? missing : ["Brak wyniku rozliczenia"],
      ...(verifiedEmpty ? { pitPayablePln: "0", vatPayablePln: "0" } : {}),
    };
  }
  return {
    missing: [],
    assumptions,
    pitPayablePln: result.pitPayablePln.toString(),
    vatPayablePln: result.vatPayablePln.toString(),
    vatCarryForwardPln: result.vat.carryForward.toString(),
    zusPayableMinor: result.zusPayableMinor.toString(),
  };
}

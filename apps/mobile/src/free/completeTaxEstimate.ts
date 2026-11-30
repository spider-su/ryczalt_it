/** Sequential backend-compatible monthly estimation starting 2026-01.
 * Only classified standard PLN invoices enter the tax engine. Use explicit
 * paid contributions when replaying periods that affect later calculations. */
import type { InvoiceLedger } from "./invoiceLedger";
import type { TaxSettings } from "./taxSettings";
import { settingsForMonth } from "./taxSettings";
import type { MonthlyTaxFacts } from "./monthlyTaxFacts";
import type { InvoiceReview } from "./monthlyInvoiceReview";
import type { SupplierVatRules } from "./purchaseVatRules";
import { ksefTaxEntries } from "./ksefTaxEntries";
import { calculateNativeMonth } from "./tax/monthly";
import { roundWholePln } from "./tax/ryczalt";
import { calculateZus, healthBand } from "./tax/zus";

export type CompleteTaxEstimate = {
  missing: string[];
  assumptions?: string[];
  provisional?: string[];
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
  supplierVatRules: SupplierVatRules = {},
  correctionLinks: Readonly<Record<string, string>> = {},
): CompleteTaxEstimate {
  if (!target.startsWith("2026-"))
    return {
      missing: ["Brak zweryfikowanych reguł podatkowych dla tego roku"],
    };
  const missing: string[] = [];
  const entries = ksefTaxEntries(ledger, target, reviews, supplierVatRules, correctionLinks);
  if (entries.missing.length) return { missing: entries.missing };
  const assumptions: string[] = [];
  const today = new Date();
  const currentMonth = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2, "0")}`;
  const opening = settingsForMonth(settingsHistory, "2026-01");
  let vatCreditPln = opening
    ? roundWholePln(BigInt(opening.openingVatMinor))
    : 0n;
  let deductionCarryMinor = 0n;
  let revenueReductionCarry = 0n;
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
    const booking = entries.months.get(month);
    const netRevenue = (booking?.revenue ?? 0n) - revenueReductionCarry;
    // A reduction exceeding this month's revenue is used against following
    // periods. The existing PIT/ZUS engine receives only recognized revenue.
    const revenue = netRevenue > 0n ? netRevenue : 0n;
    revenueReductionCarry = netRevenue < 0n ? -netRevenue : 0n;
    if (Number(month.slice(0, 4)) !== taxYear) {
      taxYear = Number(month.slice(0, 4));
      ytdRevenue = 0n;
      ytdPaidSocial = 0n;
    }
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
    if (!facts && !historical && (booking || settings.jdgActive)) {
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
        outputBeforeCorrections: booking?.outputVat ?? 0n,
        salesCorrections: 0n,
        deductibleInput: booking?.inputVat ?? 0n,
        adjustments: 0n,
        carryForward: vatCreditPln * 100n,
      },
      deductionCarryForward: deductionCarryMinor,
    });
    vatCreditPln = result.vat.carryForward;
    deductionCarryMinor = result.pit.deductionsCarryForwardMinor;
  }
  if (missing.length || !result) {
    return {
      missing: missing.length ? missing : ["Brak wyniku rozliczenia"],
    };
  }
  return {
    missing: [],
    assumptions,
    ...(entries.provisional.length ? { provisional: entries.provisional } : {}),
    pitPayablePln: result.pitPayablePln.toString(),
    vatPayablePln: result.vatPayablePln.toString(),
    vatCarryForwardPln: result.vat.carryForward.toString(),
    zusPayableMinor: result.zusPayableMinor.toString(),
  };
}

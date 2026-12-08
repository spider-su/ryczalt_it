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
import { calculateVat } from "./tax/vat";
import { calculateZus, healthBand } from "./tax/zus";

export type CompleteTaxEstimate = {
  missing: string[];
  assumptions?: string[];
  provisional?: string[];
  pitPayablePln?: string;
  vatPayablePln?: string;
  vatCarryForwardPln?: string;
  zusPayableMinor?: string;
  independentZus?: boolean;
  vatOnly?: boolean;
  formInputs?: { revenueMinor:string; socialDeductionMinor:string; healthDeductionMinor:string; taxableBasePln:string; outputVatMinor:string; inputVatMinor:string; socialDueMinor:string; healthDueMinor:string };
  breakdown?: {
    ksefRevenueMinor: string;
    recognizedRevenueMinor: string;
    ytdRevenueMinor: string;
    ytdPaidSocialMinor: string;
    zusRevenueBaseMinor: string;
    healthBandSource: "priorYear" | "defaultHigh";
    priorYearRevenueMinor: string;
    healthBand: "LOW" | "MEDIUM" | "HIGH";
    healthDueMinor: string;
    healthPaidMinor: string;
    healthDeductionMinor: string;
    taxableBasePln: string;
  };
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
  // The simplified prior-year health band and insurance settings determine
  // ZUS due independently of invoice coverage or evidence of actual payments.
  const selected = settingsForMonth(settingsHistory, target);
  const independent = selected && selected.jdgActive !== undefined && selected.qualifyingUop !== undefined &&
    selected.voluntarySickness !== undefined ? calculateZus({
      jdgActive:selected.jdgActive, qualifyingUop:selected.qualifyingUop,
      voluntarySickness:selected.voluntarySickness, zusRegime:"JDG", ytdRyczaltRevenueMinor:0n,
      explicitHealthBand:BigInt(selected.priorYearRevenueMinor || "0") > 0n ? healthBand(BigInt(selected.priorYearRevenueMinor)) : "HIGH",
    }) : undefined;
  const partial = (reasons: string[]): CompleteTaxEstimate => ({
    missing:reasons,
    ...(independent ? {zusPayableMinor:independent.totalMinor.toString(), independentZus:true} : {}),
  });
  if (entries.missing.length) return partial(entries.missing);
  const assumptions: string[] = [];
  // VAT does not depend on paid ZUS. Keep the same strict coverage and
  // correction checks as the complete estimate before publishing a VAT result.
  let vatOnly: ReturnType<typeof calculateVat> | undefined;
  if (settingsForMonth(settingsHistory,"2026-01") && monthsSince2026(target).every(m => Boolean(ledger.synchronizedMonths?.[m] && settingsForMonth(settingsHistory,m)))) {
    let credit = roundWholePln(BigInt(settingsForMonth(settingsHistory,"2026-01")!.openingVatMinor));
    for (const month of monthsSince2026(target)) {
      const row = entries.months.get(month);
      vatOnly = calculateVat({outputBeforeCorrections:row?.outputVat??0n,salesCorrections:0n,deductibleInput:row?.inputVat??0n,adjustments:0n,carryForward:credit*100n});
      credit = vatOnly.carryForward;
    }
  }
  const provisional = [...entries.provisional];
  let breakdown: CompleteTaxEstimate["breakdown"];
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
    const facts = factsByMonth[month];
    if (facts && facts.month !== month) {
      missing.push("Dane rozliczenia nie odpowiadają miesiącowi " + month);
      break;
    }
    const ksefRevenue = booking?.revenue ?? 0n;
    let bookedRevenue = ksefRevenue;
    if (facts?.confirmedRevenueMinor !== undefined) {
      const confirmed = amount(facts.confirmedRevenueMinor);
      if (confirmed < ksefRevenue) {
        provisional.push("Potwierdzony przychód w " + month + " jest niższy niż suma faktur. Sprawdź dane miesiąca.");
      } else {
        bookedRevenue = confirmed;
        if (confirmed !== ksefRevenue)
          assumptions.push("Przychód w " + month + " uzupełniono do potwierdzonej kwoty z ewidencji; VAT nadal z zapisanych faktur.");
      }
    }
    const netRevenue = bookedRevenue - revenueReductionCarry;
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
    // Standalone estimate uses the simplified prior-year method, not partial KSeF YTD.
    // Legacy zero means no usable prior-year figure was supplied.
    const priorYearRevenue = amount(settings.priorYearRevenueMinor || "0");
    const band = priorYearRevenue > 0n ? healthBand(priorYearRevenue) : "HIGH";
    const healthBandSource = priorYearRevenue > 0n ? "priorYear" : "defaultHigh";
    const expectedZus = calculateZus({
      ...zusBase,
      explicitHealthBand: band,
    });
    const socialPaid = facts
      ? amount(facts.paidZusSocialMinor)
      : expectedZus.deductibleSocialMinor;
    ytdPaidSocial += socialPaid;
    const zusRevenueBase = ytdRevenue > ytdPaidSocial ? ytdRevenue - ytdPaidSocial : 0n;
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
    breakdown = {
      ksefRevenueMinor: ksefRevenue.toString(),
      recognizedRevenueMinor: revenue.toString(),
      ytdRevenueMinor: ytdRevenue.toString(),
      ytdPaidSocialMinor: ytdPaidSocial.toString(),
      zusRevenueBaseMinor: zusRevenueBase.toString(),
      healthBand: band,
      healthBandSource,
      priorYearRevenueMinor: priorYearRevenue.toString(),
      healthDueMinor: result.zus.healthMinor.toString(),
      healthPaidMinor: healthPaid.toString(),
      healthDeductionMinor: result.pit.healthDeductionMinor.toString(),
      taxableBasePln: result.pit.taxableBasePln.toString(),
    };
    vatCreditPln = result.vat.carryForward;
    deductionCarryMinor = result.pit.deductionsCarryForwardMinor;
  }
  if (missing.length || !result) {
    return {
      ...partial(missing.length ? missing : ["Brak wyniku rozliczenia"]),
      ...(vatOnly ? {vatPayablePln:vatOnly.payable.toString(),vatCarryForwardPln:vatOnly.carryForward.toString(),vatOnly:true} : {}),
      ...(provisional.length ? {provisional} : {}),
    };
  }
  return {
    missing: [],
    assumptions,
    ...(provisional.length ? { provisional } : {}),
    ...(breakdown ? { breakdown } : {}),
    formInputs: {
      revenueMinor:result.pit.revenueMinor.toString(),
      socialDeductionMinor:result.zus.deductibleSocialMinor.toString(),
      healthDeductionMinor:result.pit.healthDeductionMinor.toString(),
      taxableBasePln:result.pit.taxableBasePln.toString(),
      outputVatMinor:result.vat.output.toString(),
      inputVatMinor:(entries.months.get(target)?.inputVat??0n).toString(),
      socialDueMinor:result.zus.socialMinor.toString(),
      healthDueMinor:result.zus.healthMinor.toString(),
    },
    pitPayablePln: result.pitPayablePln.toString(),
    vatPayablePln: result.vatPayablePln.toString(),
    vatCarryForwardPln: result.vat.carryForward.toString(),
    zusPayableMinor: result.zusPayableMinor.toString(),
  };
}

/** Payment recording is not approval of tax calculations. Complete numeric
 * estimates can be recorded explicitly even when review warnings remain. */
export function paymentLiability(value: CompleteTaxEstimate): import("./monthlyPaymentStatus").MonthLiability | undefined {
  if (value.missing.length || value.pitPayablePln === undefined ||
      value.vatPayablePln === undefined || value.zusPayableMinor === undefined) return undefined;
  return { pit: (BigInt(value.pitPayablePln) * 100n).toString(),
    vat: (BigInt(value.vatPayablePln) * 100n).toString(), zus: value.zusPayableMinor };
}

/** Calculate all surfaces from the same loaded input set. */
export function estimateTaxHistory(
  ledger: InvoiceLedger,
  settings: readonly TaxSettings[],
  latestMonth: string,
  facts: Readonly<Record<string, MonthlyTaxFacts | null>>,
  reviews: Readonly<Record<string, InvoiceReview>> = {},
  supplierRules: SupplierVatRules = {},
  links: Readonly<Record<string, string>> = {},
): Record<string, CompleteTaxEstimate> {
  return Object.fromEntries(monthsSince2026(latestMonth).map(month => [
    month, estimateCompleteTaxes(ledger, settings, month, facts, reviews, supplierRules, links),
  ]));
}

import type { CompleteTaxEstimate } from "./completeTaxEstimate";
import { taxDeadline } from "./taxDeadlines";
import type { ObligationMarks, ObligationKey } from "./monthlyPaymentStatus";
export type UpcomingPayment = {
  month: string;
  key: ObligationKey;
  due: Date;
  amountMinor: string | null;
  overdue: boolean;
  provisional: boolean;
};
export function upcomingPayments(
  periods: readonly {
    month: string;
    estimate: CompleteTaxEstimate;
    marks: ObligationMarks;
  }[],
  currentMonth: string,
  now = new Date(),
): UpcomingPayment[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(today);
  end.setDate(end.getDate() + 30);
  end.setHours(23, 59, 59, 999);
  const firstRecentMonth = new Date(
    today.getFullYear(),
    today.getMonth() - 2,
    1,
  );
  const unknownFrom = `${firstRecentMonth.getFullYear()}-${String(firstRecentMonth.getMonth() + 1).padStart(2, "0")}`;
  const result: UpcomingPayment[] = [];
  for (const { month, estimate, marks } of periods) {
    if (month > currentMonth) continue;
    const values = {
      pit:
        estimate.pitPayablePln === undefined
          ? null
          : BigInt(estimate.pitPayablePln) * 100n,
      vat:
        estimate.vatPayablePln === undefined
          ? null
          : BigInt(estimate.vatPayablePln) * 100n,
      zus:
        estimate.zusPayableMinor === undefined
          ? null
          : BigInt(estimate.zusPayableMinor),
    };
    for (const key of ["pit", "vat", "zus"] as const) {
      const due = taxDeadline(month, key);
      if (due > end) continue;
      const amount = values[key],
        paid = marks[key];
      if (amount === null && month < unknownFrom) continue;
      if (
        amount !== null &&
        (amount === 0n || (paid !== undefined && BigInt(paid) >= amount))
      )
        continue;
      if (paid !== undefined && amount === null) continue;
      result.push({
        month,
        key,
        due,
        amountMinor:
          amount === null ? null : (amount - BigInt(paid ?? "0")).toString(),
        overdue: due < today,
        provisional: Boolean(
          estimate.missing.length ||
          estimate.provisional?.length ||
          estimate.assumptions?.length,
        ),
      });
    }
  }
  return result.sort(
    (a, b) => a.due.getTime() - b.due.getTime() || a.key.localeCompare(b.key),
  );
}

/** Keep earliest-due ordering, but show one action per settlement month. */
export function upcomingPaymentMonths(rows: readonly UpcomingPayment[]): string[] {
  return [...new Set(rows.map(row => row.month))];
}

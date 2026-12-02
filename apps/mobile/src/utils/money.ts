import { Money } from '../model/accounting';
import { formatCurrency } from '../i18n';

export function formatMoney(money: Money): string {
  return formatCurrency(money.amount, money.currency);
}

export function formatMoneyWithoutCurrency(money: Money): string {
  return formatCurrency(money.amount);
}

export function formatMoneyWithCurrencyCode(money: Money): string {
  const amount = formatMoneyWithoutCurrency(money);
  return money.currency ? `${amount} ${money.currency}` : amount;
}

/** Format exact local invoice amounts without converting arbitrary minor units to floats. */
export function formatMinorUnits(minor: string, currency: string): string {
  const value = BigInt(minor);
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? "−" : ""}${(absolute / 100n).toLocaleString("pl-PL")},${(absolute % 100n).toString().padStart(2, "0")} ${currency}`;
}

/** Whole currency units for read-only displays; truncate toward zero, never alter stored minor units. */
export function formatMinorUnitsSummary(minor: string, currency: string): string {
  const whole = BigInt(minor) / 100n;
  const absolute = whole < 0n ? -whole : whole;
  return `${whole < 0n ? "−" : ""}${absolute.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0")} ${currency}`;
}

/** Exact editable decimal: omit zero groszy, but retain nonzero groszy on save. */
export function formatEditableMinorUnits(minor: string): string {
  const value = BigInt(minor);
  const absolute = value < 0n ? -value : value;
  const cents = absolute % 100n;
  return `${value < 0n ? "-" : ""}${absolute / 100n}${cents === 0n ? "" : "," + cents.toString().padStart(2, "0")}`;
}

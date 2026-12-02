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

/** Compact presentation consistent with ryczalt formatPlnSummary: omit only zero groszy. */
export function formatMinorUnitsSummary(minor: string, currency: string): string {
  const exact = formatMinorUnits(minor, currency);
  return BigInt(minor) % 100n === 0n ? exact.replace(/,00(?= )/, "") : exact;
}

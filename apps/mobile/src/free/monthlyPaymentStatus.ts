import * as FS from "expo-file-system/legacy";
import { Platform } from "react-native";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export type MonthLiability = { pit: string; vat: string; zus: string };
type PaymentMark = { paid: true; liability?: MonthLiability };

function isLiability(value: unknown): value is MonthLiability {
  return Boolean(value && typeof value === "object" && ["pit", "vat", "zus"].every(key => {
    const field = (value as Record<string, unknown>)[key];
    return typeof field === "string" && /^\d+$/.test(field);
  }));
}

export function paymentDifferences(previous?: MonthLiability, current?: MonthLiability) {
  if (!previous || !current) return [];
  return (["pit", "vat", "zus"] as const)
    .map(key => ({ key, minor: (BigInt(current[key]) - BigInt(previous[key])).toString() }))
    .filter(item => item.minor !== "0");
}

function monthIndex(month: string): number {
  if (!MONTH.test(month)) throw new Error("Invalid payment month");
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5));
}

export function inferMonthPaid(month: string, currentMonth: string): boolean {
  return monthIndex(currentMonth) - monthIndex(month) > 2;
}

function markerPath(nip: string, month: string): string {
  monthIndex(month);
  if (!/^\d{10}$/.test(nip) || month < "2026-01")
    throw new Error("Invalid payment period");
  if (Platform.OS === "web" || !FS.documentDirectory)
    throw new Error("Native storage required");
  return `${FS.documentDirectory}RyczaltIT/${nip}/${month.slice(0, 4)}/${month.slice(5)}/payment-status.json`;
}

export async function loadMonthPaymentMark(
  nip: string,
  month: string,
): Promise<PaymentMark | null> {
  const path = markerPath(nip, month);
  if (!(await FS.getInfoAsync(path)).exists) return null;
  const value: unknown = JSON.parse(await FS.readAsStringAsync(path));
  if (
    !value ||
    typeof value !== "object" ||
    !("paid" in value) ||
    value.paid !== true ||
    ("liability" in value && !isLiability(value.liability))
  )
    throw new Error("Invalid payment status");
  return value as PaymentMark;
}

export async function loadManualMonthPaid(nip: string, month: string): Promise<boolean> {
  return (await loadMonthPaymentMark(nip, month)) !== null;
}

export async function saveManualMonthPaid(
  nip: string,
  month: string,
  paid: boolean,
  liability?: MonthLiability,
): Promise<void> {
  const path = markerPath(nip, month);
  if (!paid) {
    await FS.deleteAsync(path, { idempotent: true });
    return;
  }
  await FS.makeDirectoryAsync(path.slice(0, path.lastIndexOf("/") + 1), {
    intermediates: true,
  });
  const temp = path + ".tmp";
  if (liability && !isLiability(liability)) throw new Error("Invalid payment liability");
  await FS.writeAsStringAsync(temp, JSON.stringify({ paid: true, liability }));
  await FS.moveAsync({ from: temp, to: path });
}

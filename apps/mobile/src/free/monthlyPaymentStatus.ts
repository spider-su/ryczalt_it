import * as FS from "expo-file-system/legacy";
import { Platform } from "react-native";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MARKER = '{"paid":true}';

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

export async function loadManualMonthPaid(
  nip: string,
  month: string,
): Promise<boolean> {
  const path = markerPath(nip, month);
  if (!(await FS.getInfoAsync(path)).exists) return false;
  const value: unknown = JSON.parse(await FS.readAsStringAsync(path));
  if (
    !value ||
    typeof value !== "object" ||
    !("paid" in value) ||
    value.paid !== true
  )
    throw new Error("Invalid payment status");
  return true;
}

export async function saveManualMonthPaid(
  nip: string,
  month: string,
  paid: boolean,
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
  await FS.writeAsStringAsync(temp, MARKER);
  await FS.moveAsync({ from: temp, to: path });
}

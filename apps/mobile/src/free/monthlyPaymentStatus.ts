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
  return parseMonthPaymentMark(value);
}

export function parseMonthPaymentMark(value: unknown): PaymentMark {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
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

export type ObligationKey = keyof MonthLiability;
export type ObligationMarks = Partial<Record<ObligationKey, string>>;
const keys = ["pit","vat","zus"] as const;
/** Separate file preserves legacy month-wide confirmations without rewriting them. */
export async function loadObligationMarks(nip:string, month:string):Promise<ObligationMarks> {
  const path=markerPath(nip,month).replace("payment-status.json","obligation-payments.json");
  if (!(await FS.getInfoAsync(path)).exists) {
    const legacy=await loadMonthPaymentMark(nip,month);
    return legacy?.liability ? {...legacy.liability} : {};
  }
  const value:unknown=JSON.parse(await FS.readAsStringAsync(path));
  return parseObligationMarks(value);
}

export function parseObligationMarks(value: unknown): ObligationMarks {
  if (!value || typeof value!=="object" || Array.isArray(value)) throw Error("Invalid obligation marks");
  const result:ObligationMarks={};
  for(const key of keys) {
    const amount=(value as Record<string,unknown>)[key];
    if(amount===undefined)continue;
    if(typeof amount!=="string"||!/^\d+$/.test(amount))throw Error("Invalid obligation amount");
    result[key]=amount;
  }
  return result;
}
export async function loadPaymentRecords(nip: string, month: string) {
  const [marks, old] = await Promise.all([
    loadObligationMarks(nip, month),
    loadMonthPaymentMark(nip, month),
  ]);
  return { marks, legacy: Boolean(old && !old.liability) };
}

export function describePayment(recorded: string | undefined, current: string | undefined, legacy = false): string {
  if (recorded === undefined) return legacy ? "Dawne oznaczenie miesiąca · bez kwoty" : "Brak potwierdzenia płatności";
  if (current === undefined) return "Zapisano płatność · brak bieżącego wyliczenia";
  return recorded === current ? "Oznaczono jako zapłacone" : "Kwota zmieniona po zapisaniu płatności";
}

export async function saveObligationMarks(nip:string,month:string,marks:ObligationMarks):Promise<void> {
  const path=markerPath(nip,month).replace("payment-status.json","obligation-payments.json");
  for(const key of keys) if(marks[key]!==undefined&&!/^\d+$/.test(marks[key]!)) throw Error("Invalid obligation amount");
  await FS.makeDirectoryAsync(path.slice(0,path.lastIndexOf("/")+1),{intermediates:true});
  await FS.writeAsStringAsync(path+".tmp",JSON.stringify(marks));
  await FS.moveAsync({from:path+".tmp",to:path});
}

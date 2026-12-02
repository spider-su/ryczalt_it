import { DOMParser } from "@xmldom/xmldom";
type XmlElement = NonNullable<ReturnType<DOMParser["parseFromString"]>["documentElement"]>;
import * as FS from "expo-file-system/legacy";
import { Platform } from "react-native";
import type { InvoiceDirection } from "./invoiceLedger";

/** A diagnostic KSeF document, never an accounting invoice or a tax input. */
export type IncompleteKsefInvoice = {
  ksefId: string;
  direction: InvoiceDirection;
  issueDate?: string;
  invoiceNumber?: string;
  kind?: string;
  currency?: string;
  sellerName?: string;
  netMinor?: string;
  vatMinor?: string;
  grossMinor?: string;
  reason: string;
};
const DATE = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/;
const MONEY = /^-?\d+(?:\.\d{1,2})?$/;
const ID = /^[A-Za-z0-9-]{1,160}$/;
const amount = (value: string | undefined): string | undefined => {
  if (!value || !MONEY.test(value)) return undefined;
  const [, sign, units, fractional = ""] = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value)!;
  return ((sign ? -1n : 1n) * (BigInt(units!) * 100n + BigInt(fractional.padEnd(2, "0")))).toString();
};

/** Keep only independently validated fields. Never fabricate missing monetary values. */
export function parseIncompleteKsefInvoice(
  xml: string, ksefId: string, nip: string, direction: InvoiceDirection, reason: string,
): IncompleteKsefInvoice {
  if (!ID.test(ksefId) || !/^\d{10}$/.test(nip) || !xml.trim() ||
      xml.length > 2_000_000 || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml))
    throw new Error("Unsafe KSeF source");
  let doc: ReturnType<DOMParser["parseFromString"]>;
  try {
    doc = new DOMParser({ onError: () => { throw new Error("Invalid XML"); } })
      .parseFromString(xml, "application/xml");
  } catch {
    throw new Error("Invalid KSeF XML");
  }
  const root = doc.documentElement;
  if (doc.doctype || root?.localName !== "Faktura" ||
      !root.namespaceURI?.startsWith("http://crd.gov.pl/wzor/"))
    throw new Error("Unsupported KSeF schema");
  const ns = root.namespaceURI;
  const element = (parent: XmlElement, name: string) =>
    parent.getElementsByTagNameNS(ns, name)[0];
  const text = (parent: XmlElement, name: string) => element(parent, name)?.textContent?.trim() || undefined;
  const taxpayer = element(root, direction === "issued" ? "Podmiot1" : "Podmiot2");
  if (!taxpayer || text(taxpayer, "NIP") !== nip) throw new Error("Invoice taxpayer mismatch");
  const fa = element(root, "Fa");
  if (!fa) throw new Error("Missing FA(3) invoice details");
  const direct = (name: string) =>
    Array.from(fa.childNodes).find(node => node.nodeType === 1 &&
      "localName" in node && node.localName === name)?.textContent?.trim() || undefined;
  const directSum = (pattern: RegExp): string | undefined => {
    const values = Array.from(fa.childNodes).filter(node =>
      node.nodeType === 1 && "localName" in node && pattern.test(String(node.localName)));
    if (!values.length) return undefined;
    let sum = 0n;
    for (const node of values) {
      const parsed = amount(node.textContent?.trim());
      if (parsed === undefined) return undefined;
      sum += BigInt(parsed);
    }
    return sum.toString();
  };
  const issueDate = direct("P_1");
  const currency = direct("KodWaluty");
  const seller = element(root, "Podmiot1");
  const sellerName = seller ? text(seller, "Nazwa") : undefined;
  const invoiceNumber = direct("P_2");
  const kind = direct("RodzajFaktury");
  return {
    ksefId, direction,
    ...(issueDate && DATE.test(issueDate) ? { issueDate } : {}),
    ...(invoiceNumber && invoiceNumber.length <= 256 ? { invoiceNumber } : {}),
    ...(kind && kind.length <= 30 ? { kind } : {}),
    ...(currency && /^[A-Z]{3}$/.test(currency) ? { currency } : {}),
    ...(sellerName ? { sellerName: sellerName.slice(0, 200) } : {}),
    ...(directSum(/^P_13_\d+(?:_\d+)?$/) !== undefined ? { netMinor: directSum(/^P_13_\d+(?:_\d+)?$/) } : {}),
    ...(directSum(/^P_14_[1-5]$/) !== undefined ? { vatMinor: directSum(/^P_14_[1-5]$/) } : {}),
    ...(amount(direct("P_15")) !== undefined ? { grossMinor: amount(direct("P_15")) } : {}),
    reason: reason.slice(0, 300),
  };
}

function folder(nip: string, month: string): string {
  if (Platform.OS !== "android" || !FS.documentDirectory ||
      !/^\d{10}$/.test(nip) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < "2026-01")
    throw new Error("Invalid KSeF storage context");
  return FS.documentDirectory + "RyczaltIT/" + nip + "/" +
    month.slice(0, 4) + "/" + month.slice(5) + "/incomplete/";
}
function file(nip: string, month: string, id: string): string {
  if (!ID.test(id)) throw new Error("Unsafe KSeF identifier");
  return folder(nip, month) + id + ".json";
}
export async function saveIncompleteKsefInvoice(
  nip: string, month: string, preview: IncompleteKsefInvoice,
): Promise<void> {
  const path = file(nip, month, preview.ksefId);
  await FS.makeDirectoryAsync(folder(nip, month), { intermediates: true });
  const temp = path + ".tmp";
  await FS.writeAsStringAsync(temp, JSON.stringify(preview));
  const backup = path + ".bak";
  const exists = (await FS.getInfoAsync(path)).exists;
  if (exists) await FS.moveAsync({ from: path, to: backup });
  try {
    await FS.moveAsync({ from: temp, to: path });
    if (exists) await FS.deleteAsync(backup, { idempotent: true });
  } catch (reason) {
    await FS.deleteAsync(temp, { idempotent: true });
    if (exists && !(await FS.getInfoAsync(path)).exists)
      await FS.moveAsync({ from: backup, to: path });
    throw reason;
  }
}
export async function removeIncompleteKsefInvoice(nip: string, month: string, id: string): Promise<void> {
  await FS.deleteAsync(file(nip, month, id), { idempotent: true });
}
export async function readIncompleteKsefInvoices(nip: string, month: string): Promise<IncompleteKsefInvoice[]> {
  const dir = folder(nip, month);
  if (!(await FS.getInfoAsync(dir)).exists) return [];
  const previews: IncompleteKsefInvoice[] = [];
  for (const name of await FS.readDirectoryAsync(dir)) {
    if (!name.endsWith(".json") || !ID.test(name.slice(0, -5))) continue;
    try {
      const value: IncompleteKsefInvoice = JSON.parse(await FS.readAsStringAsync(dir + name));
      if (value.ksefId === name.slice(0, -5) && ["issued", "received"].includes(value.direction) &&
          typeof value.reason === "string")
        previews.push(value);
    } catch {
      // One corrupt diagnostic must not hide the other invoices.
    }
  }
  return previews.sort((a, b) => a.ksefId.localeCompare(b.ksefId));
}

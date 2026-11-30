import { DOMParser } from "@xmldom/xmldom";
import type {
  KsefInvoice,
  InvoiceDirection,
  InvoiceKind,
} from "./invoiceLedger";

function money(value: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error("Unsupported invoice amount");
  const result =
    BigInt(match[2] ?? "0") * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
  return match[1] ? -result : result;
}
/** Namespace-aware extraction. Refuse documents we cannot interpret instead of guessing. */
export function parseMinimalFa3(
  xml: string,
  ksefId: string,
  taxpayerNip: string,
  direction: InvoiceDirection,
): KsefInvoice {
  if (
    !xml.trim() ||
    xml.length > 2_000_000 ||
    /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)
  )
    throw new Error("Unsafe invoice XML");
  let doc: ReturnType<DOMParser["parseFromString"]>;
  try {
    doc = new DOMParser({
      onError: () => {
        throw new Error("Invalid XML");
      },
    }).parseFromString(xml, "application/xml");
  } catch {
    throw new Error("Invalid invoice XML");
  }
  if (
    doc.doctype ||
    doc.documentElement?.localName !== "Faktura" ||
    !doc.documentElement.namespaceURI?.startsWith("http://crd.gov.pl/wzor/")
  )
    throw new Error("Unsupported invoice schema");
  const elements = (name: string) =>
    Array.from(doc.getElementsByTagNameNS("*", name));
  const first = (name: string) =>
    elements(name)[0]?.textContent?.trim() || undefined;
  const party = direction === "issued" ? "Podmiot1" : "Podmiot2";
  const nip = elements(party)[0]
    ?.getElementsByTagNameNS("*", "NIP")[0]
    ?.textContent?.trim();
  if (nip !== taxpayerNip) throw new Error("Invoice taxpayer mismatch");
  const issueDate = first("P_1");
  const seller = elements("Podmiot1")[0];
  const sellerNip = seller?.getElementsByTagNameNS("*", "NIP")[0]?.textContent?.trim();
  const sellerName = seller?.getElementsByTagNameNS("*", "Nazwa")[0]?.textContent?.trim();
  const serviceDescription = elements("P_7")
    .map(node => node.textContent?.trim() ?? "")
    .filter(Boolean).join("; ").slice(0, 1200) || undefined;
  const parsedSaleDate = first("P_6");
  const saleDate = parsedSaleDate && /^\d{4}-\d{2}-\d{2}$/.test(parsedSaleDate) ? parsedSaleDate : undefined;

  const currency = first("KodWaluty");
  const invoiceType = first("RodzajFaktury");
  if (
    !issueDate ||
    !/^\d{4}-\d{2}-\d{2}$/.test(issueDate) ||
    !currency ||
    !/^[A-Z]{3}$/.test(currency)
  )
    throw new Error("Missing invoice date or currency");
  const kinds: Record<string, InvoiceKind> = {
    VAT: "standard",
    KOR: "correction",
    ZAL: "advance",
    ROZ: "final",
    KOR_ZAL: "correction",
    KOR_ROZ: "correction",
  };
  const kind = invoiceType ? kinds[invoiceType] : undefined;
  if (!kind) throw new Error("Unsupported invoice type");
  const ns = doc.documentElement.namespaceURI;
  const buyer = direction === "issued" && kind !== "correction"
    ? Array.from(doc.documentElement.childNodes).find(
        (node): node is NonNullable<typeof doc.documentElement> =>
          node.nodeType === 1 && "localName" in node && node.localName === "Podmiot2" &&
          "namespaceURI" in node && node.namespaceURI === ns,
      )
    : undefined;
  const buyerIdentity = buyer?.getElementsByTagNameNS(ns, "DaneIdentyfikacyjne")[0];
  const buyerNip = (buyerIdentity ?? buyer)?.getElementsByTagNameNS(ns, "NIP")[0]?.textContent?.trim();
  const buyerName = (buyerIdentity ?? buyer)?.getElementsByTagNameNS(ns, "Nazwa")[0]?.textContent?.trim();
  const details = Array.from(doc.documentElement.childNodes).find(
    (node) =>
      node.nodeType === 1 &&
      "localName" in node &&
      node.localName === "Fa" &&
      "namespaceURI" in node &&
      node.namespaceURI === ns,
  );
  if (!details) throw new Error("Missing invoice details");
  const totals = Array.from(details.childNodes).filter(
    (node) =>
      node.nodeType === 1 &&
      "localName" in node &&
      "namespaceURI" in node &&
      node.namespaceURI === ns,
  );
  const totalText = (name: string) => totals.find(node => node.localName === name)?.textContent?.trim();
  const sum = (pattern: RegExp): bigint | null => {
    const fields = totals.filter((element) =>
      pattern.test(String(element.localName)),
    );
    return fields.length
      ? fields.reduce(
          (total, field) => {
            try { return total + money(field.textContent ?? ""); }
            catch { throw new Error(`${invoiceType}: nieprawidłowe pole ${field.localName}`); }
          },
          0n,
        )
      : null;
  };
  let net = sum(/^P_13_\d+(?:_\d+)?$/);
  let vat = sum(/^P_14_[1-5]$/);
  const grossText = totalText("P_15");
  let gross: bigint | null;
  try { gross = grossText === undefined ? null : money(grossText); }
  catch { throw new Error(`${invoiceType}: nieprawidłowe pole P_15`); }
  const vatPln = sum(/^P_14_[1-5]W$/);
  const corrected = totals.filter(node => node.localName === "DaneFaKorygowanej");
  const correctionFields = corrected.length === 1 && corrected[0] ?
    Array.from(corrected[0].childNodes).filter(node => node.nodeType === 1 && "localName" in node && "namespaceURI" in node && node.namespaceURI === ns) : [];
  const correctionField = (name: string) => {
    const fields = correctionFields.filter(node => node.localName === name);
    return fields.length === 1 ? fields[0]?.textContent?.trim() : undefined;
  };
  const reference = correctionField("NrKSeFFaKorygowanej");
  const correctionOf = kind === "correction" && reference && /^[A-Za-z0-9-]{1,160}$/.test(reference)
    ? reference : undefined;
  const beforeIssue = correctionField("DataWystFaKorygowanej");
  const correctedIssueDate = beforeIssue && /^\d{4}-\d{2}-\d{2}$/.test(beforeIssue) ? beforeIssue : undefined;
  const originalNumber = correctionField("NrFaKorygowanej");
  const correctedInvoiceNumber = originalNumber && originalNumber.length <= 256 ? originalNumber : undefined;
  const correctionTiming = totalText("TypKorekty");
  const zeroOrExemptNet = net !== null && totals
    .filter(node => /^P_13_/.test(String(node.localName)))
    .every(node => /^P_13_(6_[123]|7)$/.test(String(node.localName)));
  const hasOtherAmounts = totals.some(node => ["Zamowienie", "Rozliczenie", "P_15ZK"].includes(String(node.localName)));
  const lines = totals.filter(node => node.localName === "FaWiersz");
  const unchangedLinePairs = () => {
    const pairs = new Map<string, { before?: string; after?: string }>();
    for (const line of lines) {
      const values = new Map(Array.from(line.childNodes)
        .filter(node => node.nodeType === 1 && "localName" in node && "namespaceURI" in node && node.namespaceURI === ns)
        .map(node => [node.localName, node.textContent?.trim()]));
      const id = values.get("NrWierszaFa");
      const netText = values.get("P_11");
      if (!id || !netText || !/^-?\d+(?:\.\d{1,2})?$/.test(netText) || !values.get("P_12")) return false;
      const group = values.get("StanPrzed") === "1" ? "before" : "after";
      const pair = pairs.get(id) ?? {};
      if (pair[group] !== undefined) return false;
      pair[group] = JSON.stringify(["P_8B", "P_9A", "P_9B", "P_10", "P_11", "P_11A", "P_11Vat",
        "P_12", "P_12_XII", "KursWaluty"].map(key => values.get(key)));
      pairs.set(id, pair);
    }
    return Array.from(pairs.values()).every(pair => pair.before === pair.after);
  };
  // FA(3) P_15 is the signed change. A linked zero document without amount
  // lines and with no nonzero summary fields matches the backend date-only case.
  const nonFinancial = invoiceType === "KOR" && Boolean(correctionOf) && !hasOtherAmounts &&
    gross === 0n && (net === null || net === 0n) && (vat === null || vat === 0n) &&
    (vatPln === null || vatPln === 0n) && unchangedLinePairs();
  if (nonFinancial) {
    net = 0n;
    vat = 0n;
  }
  if (vat === null && vatPln === null && zeroOrExemptNet) vat = 0n;
  if (net === null && gross !== null && vat !== null) net = gross - vat;
  if (vat === null && gross !== null && net !== null) vat = gross - net;
  if (gross === null && net !== null && vat !== null) gross = net + vat;
  if (gross === null || net === null || vat === null)
    throw new Error(`${invoiceType}: Invoice totals are incomplete (${[
      net === null ? "P_13" : "", vat === null ? "P_14" : "", gross === null ? "P_15" : "",
    ].filter(Boolean).join(", ")})`);
  return {
    ...(kind === "correction"
      ? { correctionOf, correctedIssueDate, correctedInvoiceNumber, correctionMetadataChecked: true as const,
          ...(correctionTiming === "1" || correctionTiming === "2" || correctionTiming === "3" ? { correctionTiming } : {}),
          ...(nonFinancial && lines.length === 0 && saleDate && correctedIssueDate && correctedInvoiceNumber ? { correctedSaleDate: saleDate } : {}),
          correctionAmountMode: "delta" as const }
      : {}),
    vatPlnMinor: vatPln?.toString(),
    ...(sellerNip && /^\d{10}$/.test(sellerNip) ? { sellerNip } : {}),
    ...(sellerName ? { sellerName: sellerName.slice(0,200) } : {}),
    ...(direction === "issued" && kind !== "correction" ? { buyerIdentityChecked: true as const } : {}),
    ...(buyerNip && /^\d{10}$/.test(buyerNip) ? { buyerNip } : {}),
    ...(buyerName ? { buyerName: buyerName.slice(0, 200) } : {}),
    ...(serviceDescription ? { serviceDescription } : {}),
    ...(saleDate ? { saleDate } : {}),
    ksefId,
    ...(totalText("P_2") ? { invoiceNumber: totalText("P_2") } : {}),
    taxpayerNip,
    direction,
    kind,
    issueDate,
    currency,
    grossMinor: gross.toString(),
    netMinor: net.toString(),
    vatMinor: vat.toString(),
    classification: "unclassified",
    source: "ksef",
  };
}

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
  const sum = (pattern: RegExp): bigint | null => {
    const fields = totals.filter((element) =>
      pattern.test(String(element.localName)),
    );
    return fields.length
      ? fields.reduce(
          (total, field) => total + money(field.textContent ?? ""),
          0n,
        )
      : null;
  };
  let net = sum(/^P_13_\d+(?:_\d+)?$/);
  let vat = sum(/^P_14_[1-5]$/);
  const grossText = first("P_15");
  let gross = grossText ? money(grossText) : null;
  if (net === null && gross !== null && vat !== null) net = gross - vat;
  if (vat === null && gross !== null && net !== null) vat = gross - net;
  if (gross === null && net !== null && vat !== null) gross = net + vat;
  if (gross === null || net === null || vat === null)
    throw new Error("Invoice totals are incomplete");
  const vatPln = sum(/^P_14_[1-5]W$/);
  const corrected = elements("DaneFaKorygowanej");
  const references = corrected.map((element) =>
    Array.from(element.getElementsByTagNameNS("*", "NrKSeFFaKorygowanej"))[0]?.textContent?.trim(),
  ).filter((value): value is string => Boolean(value));
  // The KSeF ID is the only safe automatic link. Invoice number alone may not be unique.
  const correctionOf = kind === "correction" && corrected.length === 1 && references.length === 1
    ? references[0] : undefined;
  return {
    ...(kind === "correction"
      ? { correctionOf, ...(invoiceType === "KOR" ? { correctionAmountMode: "delta" as const } : {}) }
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

import { beforeEach, describe, expect, it, vi } from "vitest";
const files = new Map<string, string>();
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => ({
  encryptInvoiceRecord: async (value: string, context: string) => `v1:${context}:${value.split("").reverse().join("")}`,
  decryptInvoiceRecord: async (value: string, context: string) => {
    const prefix = `v1:${context}:`;
    if (!value.startsWith(prefix)) throw new Error("Invalid ciphertext");
    return value.slice(prefix.length).split("").reverse().join("");
  },
}) }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("./secureInvoiceLedger", () => ({
  readSecureLedger: vi.fn(async (nip: string) => ({ taxpayerNip: nip, invoices: [] })),
  deleteSecureLedger: vi.fn(async () => {}),
}));
vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///test/",
  makeDirectoryAsync: vi.fn(async () => {}),
  getInfoAsync: vi.fn(async (path: string) => ({ exists: files.has(path) || [...files.keys()].some(k => k.startsWith(path)) })),
  readAsStringAsync: vi.fn(async (path: string) => { if (!files.has(path)) throw Error("missing"); return files.get(path)!; }),
  writeAsStringAsync: vi.fn(async (path: string, value: string) => { files.set(path, value); }),
  moveAsync: vi.fn(async ({ from, to }: { from: string; to: string }) => { files.set(to, files.get(from)!); files.delete(from); }),
  deleteAsync: vi.fn(async (path: string) => { for (const key of files.keys()) if (key.startsWith(path)) files.delete(key); }),
  readDirectoryAsync: vi.fn(async (path: string) => [...new Set([...files.keys()].filter(k => k.startsWith(path)).map(k => k.slice(path.length).split("/")[0]))]),
}));
import { deleteInvoiceLedger, persistInvoiceLedger, readInvoiceLedger } from "./jsonInvoiceLedger";
import { readSecureLedger, deleteSecureLedger } from "./secureInvoiceLedger";
import { estimateCompleteTaxes, monthsSince2026 } from "./completeTaxEstimate";
import { parseMinimalFa3 } from "./parseMinimalFa3";
import { projectEffectiveInvoices } from "./effectiveInvoices";
import type { TaxSettings } from "./taxSettings";
const nip = "8133703437";
const invoice = (id: string) => ({ source: "ksef" as const, taxpayerNip: nip, ksefId: id,
  direction: "received" as const, kind: "standard" as const, issueDate: "2026-09-16",
  currency: "PLN", grossMinor: "12300", netMinor: "10000", vatMinor: "2300",
  classification: "unclassified" as const });
describe("local JSON invoice persistence", () => {
  beforeEach(() => { files.clear(); vi.clearAllMocks(); });
  it("parses a July non-financial FA(3) correction and calculates November before and after reload without approval", async () => {
    const xml = (date: string, fields: string) => `<Faktura xmlns="http://crd.gov.pl/wzor/example/fa3">
      <Podmiot1><NIP>${nip}</NIP></Podmiot1><Fa><KodWaluty>PLN</KodWaluty><P_1>${date}</P_1>${fields}</Fa></Faktura>`;
    const standard = "<RodzajFaktury>VAT</RodzajFaktury><P_13_1>10000</P_13_1><P_14_1>2300</P_14_1><P_15>12300</P_15>";
    const original = parseMinimalFa3(xml("2026-07-02", standard), "JULY-ORIGINAL", nip, "issued");
    const correction = parseMinimalFa3(xml("2026-07-15",
      "<RodzajFaktury>KOR</RodzajFaktury><P_15>0</P_15><P_6>2026-07-01</P_6><DaneFaKorygowanej><NrKSeFFaKorygowanej>JULY-ORIGINAL</NrKSeFFaKorygowanej><NrFaKorygowanej>FV/1</NrFaKorygowanej><DataWystFaKorygowanej>2026-07-02</DataWystFaKorygowanej></DaneFaKorygowanej>"),
    "JULY-CORRECTION", nip, "issued");
    const november = parseMinimalFa3(xml("2026-11-02", standard), "NOVEMBER", nip, "issued");
    const months = monthsSince2026("2026-11");
    const facts = Object.fromEntries(months.map(month => [month, {
      month, openingVatMinor:"0", paidZusSocialMinor:"0", paidZusHealthMinor:"0",
    }]));
    const coverage = Object.fromEntries(months.map(month => [month, "2026-11-30T12:00:00Z"]));
    const config: TaxSettings = { effectiveFrom:"2026-01", ryczaltRate:"12", vatPayer:true, settlement:"monthly",
      priorYearRevenueMinor:"0", openingVatMinor:"0", paidZusSocialMinor:"0", paidZusHealthMinor:"0",
      jdgActive:true, qualifyingUop:false, voluntarySickness:false };
    await persistInvoiceLedger({ taxpayerNip:nip,invoices:[correction] });
    await persistInvoiceLedger({ taxpayerNip:nip,invoices:[original,november],synchronizedMonths:coverage });
    const saved = await readInvoiceLedger(nip);
    expect(projectEffectiveInvoices(saved.invoices).invoices).toMatchObject([
      { ksefId:"JULY-ORIGINAL", correctionCount:1, grossMinor:"1230000" }, { ksefId:"NOVEMBER" },
    ]);
    expect(estimateCompleteTaxes({...saved,synchronizedMonths:{"2026-11":coverage["2026-11"]!}},
      [config],"2026-11",facts)).not.toHaveProperty("pitPayablePln");
    await persistInvoiceLedger({ taxpayerNip:nip,invoices:[correction] });
    vi.resetModules();
    const { readInvoiceLedger: reopen } = await import("./jsonInvoiceLedger");
    const reopened = await reopen(nip);
    const result = estimateCompleteTaxes(saved,[config],"2026-11",facts);
    // No prior-year revenue: default to the high health band (1495.04 PLN)
    // plus JDG social contributions (1788.29 PLN). Explicit paid facts remain zero.
    expect(result).toMatchObject({ missing:[], pitPayablePln:"1200",vatPayablePln:"2300",zusPayableMinor:"328333",
      breakdown:{healthBand:"HIGH",healthBandSource:"defaultHigh",healthDueMinor:"149504",healthPaidMinor:"0"} });
    expect(result.provisional).toBeUndefined();
    expect(estimateCompleteTaxes(reopened,[config],"2026-11",facts)).toEqual(result);
    expect(reopened.invoices).toHaveLength(3);
  });
  it("persists invoices and month completion across restarts", async () => {
    await persistInvoiceLedger({ taxpayerNip: nip, invoices: [invoice("ksef-1")], synchronizedMonths: { "2026-09": "2026-11-26T13:00:00Z" } });
    expect([...files.values()].every(value => value.startsWith("{"))).toBe(true);
    expect([...files.values()].some(value => value.includes("12300"))).toBe(true);
    expect((await readInvoiceLedger(nip)).invoices).toEqual([invoice("ksef-1")]);
    expect((await readInvoiceLedger(nip)).synchronizedMonths?.["2026-09"]).toBe("2026-11-26T13:00:00Z");
  });
  it("does not overwrite immutable invoice content", async () => {
    await persistInvoiceLedger({ taxpayerNip: nip, invoices: [invoice("ksef-1")] });
    await expect(persistInvoiceLedger({ taxpayerNip: nip, invoices: [{ ...invoice("ksef-1"), grossMinor: "1" }] })).rejects.toThrow("Conflicting");
  });
  it("migrates secure records only after encrypted content can be read back", async () => {
    vi.mocked(readSecureLedger).mockResolvedValueOnce({ taxpayerNip: nip, invoices: [invoice("ksef-1")] });
    expect((await readInvoiceLedger(nip)).invoices).toEqual([invoice("ksef-1")]);
    expect(deleteSecureLedger).toHaveBeenCalledWith(nip);
  });
  it("converts an authenticated legacy record to JSON after validation", async () => {
    const relative = `RyczaltIT/${nip}/2026/09/invoices/ksef-1.json`;
    const path = "file:///test/" + relative;
    const value = JSON.stringify(invoice("ksef-1"));
    files.set(path, `v1:${relative}:${value.split("").reverse().join("")}`);
    expect((await readInvoiceLedger(nip)).invoices).toEqual([invoice("ksef-1")]);
    expect(files.get(path)).toBe(value);
  });
  it("fails closed on corrupted records without removing them", async () => {
    const path = `file:///test/RyczaltIT/${nip}/2026/09/invoices/ksef-1.json`;
    files.set(path, "v1:corrupt");
    await expect(readInvoiceLedger(nip)).rejects.toThrow("Invalid ciphertext");
    expect(files.has(path)).toBe(true);
    expect(deleteSecureLedger).not.toHaveBeenCalled();
  });
  it("supports multiple invoices without a secure-store payload limit", async () => {
    await persistInvoiceLedger({ taxpayerNip: nip, invoices: Array.from({ length: 100 }, (_, i) => invoice("ksef-" + i)) });
    expect((await readInvoiceLedger(nip)).invoices).toHaveLength(100);
    await deleteInvoiceLedger(nip);
    expect((await readInvoiceLedger(nip)).invoices).toHaveLength(0);
  });
});

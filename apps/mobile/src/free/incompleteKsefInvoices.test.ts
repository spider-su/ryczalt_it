import { describe, expect, it, vi } from "vitest";
vi.mock("expo-file-system/legacy", () => ({ documentDirectory: "file:///app/", makeDirectoryAsync: vi.fn(), writeAsStringAsync: vi.fn(), moveAsync: vi.fn(), deleteAsync: vi.fn(), getInfoAsync: vi.fn(), readDirectoryAsync: vi.fn() }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
import { parseIncompleteKsefInvoice } from "./incompleteKsefInvoices";

const xml = `<Faktura xmlns="http://crd.gov.pl/wzor/example/fa3"><Podmiot1><NIP>1111111111</NIP><Nazwa>Sprzedawca</Nazwa></Podmiot1><Podmiot2><NIP>2222222222</NIP></Podmiot2><Fa><RodzajFaktury>KOR</RodzajFaktury><P_1>2026-11-10</P_1><P_2>FV/2</P_2><KodWaluty>PLN</KodWaluty><P_13_1>10.00</P_13_1><P_14_1>broken</P_14_1><P_15>12.30</P_15></Fa></Faktura>`;

describe("partial KSeF import", () => {
  it("keeps independently parsed fields, without inventing missing VAT", () => {
    const preview = parseIncompleteKsefInvoice(xml, "CORRECTION", "1111111111", "issued", "Invalid VAT");
    expect(preview).toMatchObject({ ksefId: "CORRECTION", issueDate: "2026-11-10", invoiceNumber: "FV/2",
      kind: "KOR", netMinor: "1000", grossMinor: "1230", sellerName: "Sprzedawca", reason: "Invalid VAT" });
    expect(preview).not.toHaveProperty("vatMinor");
    expect(preview).not.toHaveProperty("correctionOf");
  });
  it("does not accept a different taxpayer, unsafe XML, or invented KSeF IDs", () => {
    expect(() => parseIncompleteKsefInvoice(xml, "CORR", "3333333333", "issued", "bad")).toThrow("mismatch");
    expect(() => parseIncompleteKsefInvoice("<!DOCTYPE Faktura>" + xml, "CORR", "1111111111", "issued", "bad")).toThrow();
    expect(() => parseIncompleteKsefInvoice(xml, "../CORR", "1111111111", "issued", "bad")).toThrow();
  });
  it("refuses malformed documents rather than saving untrusted fragments", () => {
    expect(() => parseIncompleteKsefInvoice(xml.replace("</Faktura>", ""), "CORR", "1111111111", "issued", "bad")).toThrow();
  });
});

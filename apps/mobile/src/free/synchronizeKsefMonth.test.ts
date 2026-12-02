import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ correctionLinks: vi.fn(), saveCorrectionLink: vi.fn(), invalidate: vi.fn(), list: vi.fn(), download: vi.fn(), write: vi.fn(), company: vi.fn(), credential: vi.fn(), auth: vi.fn(), read: vi.fn(), parse: vi.fn(), preview: vi.fn(), savePreview: vi.fn(), removePreview: vi.fn() }));
vi.mock("./correctionLinks", () => ({ loadCorrectionLinks: mocks.correctionLinks, saveCorrectionLink: mocks.saveCorrectionLink }));
vi.mock("./ksefAuth", () => ({ KsefAuthClient: class { authenticate = mocks.auth; } }));
vi.mock("./ksefNativeEncryption", () => ({ KsefAndroidEncryptor: class {} }));
vi.mock("./ksefCredentials", () => ({ getKsefTokenForAuthentication: mocks.credential }));
vi.mock("./durableKsefPacing", () => ({ paceDurableKsef: vi.fn().mockResolvedValue(undefined) }));
vi.mock("./ksefInvoiceReader", () => ({ KsefInvoiceReader: class { list = mocks.list; downloadXml = mocks.download; } }));
vi.mock("./parseMinimalFa3", () => ({ parseMinimalFa3: mocks.parse }));
vi.mock("./incompleteKsefInvoices", () => ({ parseIncompleteKsefInvoice: mocks.preview, saveIncompleteKsefInvoice: mocks.savePreview, removeIncompleteKsefInvoice: mocks.removePreview }));
vi.mock("./jsonInvoiceLedger", () => ({ readInvoiceLedger: mocks.read, persistInvoiceLedger: mocks.write, invalidateInvoiceMonth: mocks.invalidate }));
vi.mock("./localCompany", () => ({ loadCompany: mocks.company }));
import { KsefRateLimitError } from "./ksefRateLimit";
import { synchronizeKsefMonth } from "./synchronizeKsefMonth";
import type { KsefInvoice } from "./invoiceLedger";
import { projectEffectiveInvoices } from "./effectiveInvoices";
const nip = "8133703437";
const ledger = { taxpayerNip: nip, invoices: [] };
beforeEach(() => { vi.resetAllMocks(); mocks.correctionLinks.mockResolvedValue({}); mocks.saveCorrectionLink.mockResolvedValue(undefined); mocks.credential.mockResolvedValue("token"); mocks.auth.mockResolvedValue({accessToken:"access"}); mocks.read.mockResolvedValue(ledger); mocks.company.mockResolvedValue({nip}); mocks.list.mockResolvedValue({invoices:[],hasMore:false}); mocks.write.mockResolvedValue(undefined); mocks.savePreview.mockResolvedValue(undefined); mocks.removePreview.mockResolvedValue(undefined); });
describe("KSeF synchronization commit", () => {
  const old: KsefInvoice = { taxpayerNip: nip, source: "ksef", ksefId: "LEGACY-SALE", direction: "issued",
    kind: "standard", issueDate: "2026-11-10", currency: "PLN", grossMinor: "12300", netMinor: "10000",
    vatMinor: "2300", classification: "taxable", invoiceNumber: "FV/1" };

  function listLegacyInvoice() {
    mocks.read.mockResolvedValue({ ...ledger, invoices: [old] });
    mocks.list.mockResolvedValueOnce({ invoices: [{ ksefNumber: old.ksefId }], hasMore: false });
  }

  it("enriches an old sale with buyer metadata and preserves its original amounts and status", async () => {
    listLegacyInvoice();
    mocks.download.mockResolvedValue("<xml/>");
    mocks.parse.mockReturnValue({ ...old, classification: "unclassified", invoiceNumber: undefined,
      buyerNip: "2222222222", buyerName: "Demo", buyerIdentityChecked: true });
    const result = await synchronizeKsefMonth(nip, "2026-11");
    expect(result.invoices[0]).toMatchObject({ ...old, buyerNip: "2222222222", buyerName: "Demo", buyerIdentityChecked: true });
    expect(mocks.write.mock.calls[0]?.[0].invoices[0]).toMatchObject({ ...old, buyerName: "Demo" });
  });

  it("keeps existing data and coverage when optional buyer backfill is unavailable", async () => {
    listLegacyInvoice();
    mocks.download.mockRejectedValue(new Error("Unavailable"));
    const result = await synchronizeKsefMonth(nip, "2026-11");
    expect(result.invoices).toEqual([old]);
    expect(result.synchronizedMonths?.["2026-11"]).toBeTruthy();
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });
  it("commits only the selected month's coverage after both roles succeed", async () => {
    const result = await synchronizeKsefMonth(nip, "2026-11");
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect(mocks.write).toHaveBeenCalledTimes(1);
    expect(result.synchronizedMonths?.["2026-11"]).toBeTruthy();
    expect(result.synchronizedMonths?.["2026-10"]).toBeUndefined();
  });
  it("never writes coverage when the second role fails", async () => {
    mocks.list.mockResolvedValueOnce({invoices:[],hasMore:false}).mockRejectedValueOnce(new Error("denied"));
    await expect(synchronizeKsefMonth(nip, "2026-11")).rejects.toThrow();
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("keeps successfully downloaded invoices but does not mark a month complete after a malformed invoice", async () => {
    const good = { ksefNumber: "1234567890-20260901-AAA" };
    const bad = { ksefNumber: "1234567890-20260901-BBB" };
    mocks.read.mockResolvedValue({ ...ledger, synchronizedMonths: { "2026-09": "2026-09-30T00:00:00Z" } });
    mocks.list.mockResolvedValueOnce({invoices:[good,bad],hasMore:false}).mockResolvedValueOnce({invoices:[],hasMore:false});
    mocks.download.mockResolvedValue("<xml/>");
    mocks.parse.mockReturnValueOnce({ksefId:good.ksefNumber,taxpayerNip:nip,direction:"issued",kind:"standard",issueDate:"2026-09-01",currency:"PLN",grossMinor:"12300",netMinor:"10000",vatMinor:"2300",classification:"unclassified",source:"ksef"})
      .mockImplementationOnce(() => { throw new Error("Unsupported invoice type"); });
    mocks.preview.mockReturnValue({ksefId:bad.ksefNumber,direction:"issued",reason:"Unsupported invoice type",issueDate:"2026-09-01",grossMinor:"10000"});
    await expect(synchronizeKsefMonth(nip,"2026-09")).rejects.toThrow("Parsowanie XML: Unsupported invoice type");
    expect(mocks.preview).toHaveBeenCalledWith("<xml/>", bad.ksefNumber, nip, "issued", "Unsupported invoice type");
    expect(mocks.savePreview).toHaveBeenCalledWith(nip, "2026-09", expect.objectContaining({ksefId:bad.ksefNumber, grossMinor:"10000"}));
    expect(mocks.removePreview).toHaveBeenCalledWith(nip, "2026-09", good.ksefNumber);
    expect(mocks.write).toHaveBeenCalledTimes(1);
    expect(mocks.invalidate).toHaveBeenCalledWith(nip, "2026-09");
    expect(mocks.write.mock.calls[0]?.[0].invoices).toHaveLength(1);
    expect(mocks.write.mock.calls[0]?.[0].synchronizedMonths?.["2026-09"]).toBeUndefined();
  });
  it("repairs legacy metadata, recovers the missing original by KSeF ID, and merges only once after resync", async () => {
    const original: KsefInvoice = { ...old, ksefId: "ORIGINAL-KSEF", issueDate:"2026-07-02", buyerIdentityChecked: true };
    const legacy: KsefInvoice = { taxpayerNip: nip, source:"ksef", ksefId:"CORR-KSEF", direction:"issued",
      kind:"correction", issueDate:"2026-11-10", currency:"PLN", grossMinor:"-12300", netMinor:"-10000", vatMinor:"-2300", classification:"unclassified" };
    mocks.read.mockResolvedValue({taxpayerNip:nip,invoices:[legacy]});
    mocks.list.mockResolvedValueOnce({invoices:[{ksefNumber:legacy.ksefId}],hasMore:false})
      .mockResolvedValueOnce({invoices:[],hasMore:false});
    mocks.download.mockResolvedValue("<xml/>");
    mocks.parse.mockReturnValueOnce({...legacy,correctionOf:"ORIGINAL-KSEF",correctionAmountMode:"delta",
      correctionTiming: "2", correctedIssueDate: original.issueDate, correctionMetadataChecked: true})
      .mockReturnValueOnce(original);
    const repaired = await synchronizeKsefMonth(nip,"2026-11");
    expect(mocks.write.mock.calls[0]?.[0].invoices[0]).toMatchObject({
      ksefId:legacy.ksefId, correctionOf:"ORIGINAL-KSEF", correctionMetadataChecked:true, netMinor:legacy.netMinor,
    });
    expect(mocks.download).toHaveBeenCalledWith("access", "ORIGINAL-KSEF");
    expect(mocks.write).toHaveBeenCalledTimes(3);
    expect(repaired.synchronizedMonths?.["2026-07"]).toBeUndefined();
    expect(projectEffectiveInvoices(repaired.invoices).invoices).toMatchObject([{ ksefId: original.ksefId, grossMinor: "0" }]);
    mocks.read.mockResolvedValue(repaired);
    mocks.list.mockResolvedValueOnce({invoices:[{ksefNumber:legacy.ksefId}],hasMore:false});
    const repeated = await synchronizeKsefMonth(nip, "2026-11");
    expect(mocks.download).toHaveBeenCalledTimes(2);
    expect(repeated.invoices).toEqual(repaired.invoices);
  });
  it("persists a completed invoice before stopping on a rate limit", async () => {
    mocks.list.mockResolvedValueOnce({invoices:[{ksefNumber:old.ksefId},{ksefNumber:"NEXT"},{ksefNumber:"LATER"}],hasMore:false});
    mocks.download.mockResolvedValueOnce("<xml/>").mockRejectedValueOnce(new KsefRateLimitError(Date.now()+60000));
    mocks.parse.mockReturnValueOnce(old);
    await expect(synchronizeKsefMonth(nip,"2026-11")).rejects.toBeInstanceOf(KsefRateLimitError);
    expect(mocks.download).toHaveBeenCalledTimes(2);
    expect(mocks.write).toHaveBeenCalledTimes(1);
    expect(mocks.write.mock.calls[0]?.[0].invoices).toHaveLength(1);
  });
  it("does not write after a company change", async () => {
    mocks.company.mockResolvedValue({nip:"0000000000"});
    await expect(synchronizeKsefMonth(nip, "2026-11")).rejects.toThrow("company changed");
    expect(mocks.write).not.toHaveBeenCalled();
  });
});

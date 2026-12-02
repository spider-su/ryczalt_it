import { describe, expect, it, vi } from "vitest";
vi.mock("./jsonInvoiceLedger", () => ({ readInvoiceLedger: vi.fn() }));
vi.mock("./synchronizeKsefMonth", () => ({ synchronizeKsefMonth: vi.fn() }));
vi.mock("./correctionLinks", () => ({ loadCorrectionLinks: async () => ({}) }));
import { HISTORICAL_MONTH_DELAY_MS, monthsToSynchronize, synchronizeKsefHistory } from "./synchronizeKsefHistory";
import { KsefRateLimitError } from "./ksefRateLimit";
import { readInvoiceLedger } from "./jsonInvoiceLedger";
import { synchronizeKsefMonth } from "./synchronizeKsefMonth";
import type { KsefInvoice } from "./invoiceLedger";
describe("global KSeF synchronization coverage", () => {
  it("revisits covered historical months with legacy correction metadata or missing ancestors", async () => {
    const nip = "1111111111";
    const legacy: KsefInvoice = {
      ksefId: "LEGACY", taxpayerNip: nip, source: "ksef", kind: "correction", direction: "issued",
      issueDate: "2026-04-12", currency: "PLN", netMinor: "-100", vatMinor: "-23", grossMinor: "-123",
      classification: "unclassified",
    };
    const invoices: KsefInvoice[] = [legacy, { ...legacy, ksefId: "ORPHAN", issueDate: "2026-07-10",
      correctionMetadataChecked: true, correctionAmountMode: "delta", correctionOf: "MISSING" }];
    const coverage = Object.fromEntries(Array.from({ length: 11 }, (_, i) =>
      [`2026-${String(i + 1).padStart(2, "0")}`, "covered"]));
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
      vi.mocked(readInvoiceLedger).mockResolvedValue({ taxpayerNip: nip, invoices, synchronizedMonths: coverage });
      vi.mocked(synchronizeKsefMonth).mockReset().mockResolvedValue({ taxpayerNip: nip, invoices });
      const delay = vi.fn(async (_ms: number) => {});
      await synchronizeKsefHistory(nip, undefined, delay);
      expect(delay).toHaveBeenCalledTimes(3);
      expect(delay).toHaveBeenCalledWith(HISTORICAL_MONTH_DELAY_MS);
      expect(vi.mocked(synchronizeKsefMonth).mock.calls.map(([, month]) => month)).toEqual(
        ["2026-11", "2026-10", "2026-07", "2026-04"]);
    } finally { vi.useRealTimers(); }
  });
  it("refreshes a completed old month with missing supplier metadata", () => {
    expect(monthsToSynchronize({"2026-01":"x","2026-02":"x","2026-03":"x","2026-04":"x"}, "2026-04", ["2026-01"])).toEqual(["2026-01","2026-03","2026-04"]);
  });
  it("continues importing other months after one month fails", async () => {
    vi.mocked(readInvoiceLedger).mockResolvedValue({taxpayerNip:"8133703437",invoices:[]});
    vi.mocked(synchronizeKsefMonth).mockReset();
    vi.mocked(synchronizeKsefMonth).mockRejectedValueOnce(new Error("Temporary KSeF failure"))
      .mockResolvedValue({taxpayerNip:"8133703437",invoices:[]});
    await expect(synchronizeKsefHistory("8133703437", undefined, async () => {})).rejects.toThrow("Temporary KSeF failure");
    expect(vi.mocked(synchronizeKsefMonth).mock.calls.length).toBeGreaterThan(1);
  });
  it("stops history immediately on rate limiting", async () => {
    vi.mocked(readInvoiceLedger).mockResolvedValue({taxpayerNip:"8133703437",invoices:[]});
    vi.mocked(synchronizeKsefMonth).mockReset().mockRejectedValue(new KsefRateLimitError(Date.now()+60000));
    await expect(synchronizeKsefHistory("8133703437", undefined, async () => {})).rejects.toBeInstanceOf(KsefRateLimitError);
    expect(synchronizeKsefMonth).toHaveBeenCalledTimes(1);
  });
  it("initially covers every month since January 2026", () => {
    expect(monthsToSynchronize({}, "2026-04")).toEqual(["2026-01","2026-02","2026-03","2026-04"]);
  });
  it("refreshes current and previous month while retrying uncovered history", () => {
    expect(monthsToSynchronize({"2026-01":"2026-02-01T10:00:00Z","2026-03":"2026-04-01T10:00:00Z"}, "2026-04")).toEqual(["2026-02","2026-03","2026-04"]);
  });
  it("never considers a month covered based only on invoice count", () => {
    expect(monthsToSynchronize({"2026-01":"2026-02-01T10:00:00Z"}, "2026-02")).toEqual(["2026-01","2026-02"]);
  });
});

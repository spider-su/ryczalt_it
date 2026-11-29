import { describe, expect, it, vi } from "vitest";
import { fetchNbpRate, netPlnFromNbp, priorBusinessDay } from "./nbpInvoiceFx";
describe("NBP FX accounting parity", () => {
  it("uses previous business day including weekends", () => {
    expect(priorBusinessDay("2026-07-13")).toBe("2026-07-10");
    expect(priorBusinessDay("2026-07-14")).toBe("2026-07-13");
  });
  it("selects latest published prior table, never a future rate", async () => {
    const transport=vi.fn(async () => new Response(JSON.stringify({
      rates:[{effectiveDate:"2026-07-09",mid:4.2551},
        {effectiveDate:"2026-07-10",mid:4.2561},
        {effectiveDate:"2026-07-13",mid:4.2501}],
    }),{status:200}));
    const quote=await fetchNbpRate("EUR","2026-07-13",transport as typeof fetch);
    expect(quote).toEqual({currency:"EUR",requestedDate:"2026-07-10",
      effectiveDate:"2026-07-10",rateScaled:"42561"});
    expect(transport.mock.calls.length).toBe(1);
    expect(netPlnFromNbp("10000",quote.rateScaled)).toBe("42561");
  });
  it("uses half-up rounding, preserving negative adjustments",()=>{
    expect(netPlnFromNbp("1","45000")).toBe("5");
    expect(netPlnFromNbp("-1","45000")).toBe("-5");
    expect(netPlnFromNbp("1","42561")).toBe("4");
  });
  it("refuses unsupported currencies and unavailable tables",async()=>{
    await expect(fetchNbpRate("CHF","2026-07-13")).rejects.toThrow("EUR and USD");
    const transport=vi.fn(async () => new Response(JSON.stringify({rates:[]}),{status:200}));
    await expect(fetchNbpRate("EUR","2026-07-13",transport as typeof fetch)).rejects.toThrow("valid rate");
  });
});

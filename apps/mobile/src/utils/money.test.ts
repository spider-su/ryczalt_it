import { describe, expect, it } from "vitest";
import { formatMinorUnits, formatMinorUnitsSummary } from "./money";
describe("compact money presentation", () => {
  it("omits zero groszy and preserves nonzero groszy", () => {
    expect(formatMinorUnitsSummary("1500000", "zł")).toBe("15\u00a0000 zł");
    expect(formatMinorUnitsSummary("11453", "PLN")).toBe("114,53 PLN");
    expect(formatMinorUnitsSummary("41150", "PLN")).toBe("411,50 PLN");
    expect(formatMinorUnitsSummary("0", "zł")).toBe("0 zł");
    expect(formatMinorUnitsSummary("-100", "EUR")).toBe("−1 EUR");
    expect(formatMinorUnitsSummary("-101", "EUR")).toBe("−1,01 EUR");
    expect(formatMinorUnits("100", "PLN")).toBe("1,00 PLN");
  });
});

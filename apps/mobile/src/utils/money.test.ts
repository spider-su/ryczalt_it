import { describe, expect, it } from "vitest";
import { formatMinorUnits, formatMinorUnitsSummary, formatEditableMinorUnits } from "./money";
describe("compact money presentation", () => {
  it("omits all groszy without modifying exact amounts", () => {
    expect(formatMinorUnitsSummary("1500000", "zł")).toBe("15\u00a0000 zł");
    expect(formatMinorUnitsSummary("11453", "PLN")).toBe("114 PLN");
    expect(formatMinorUnitsSummary("41150", "PLN")).toBe("411 PLN");
    expect(formatMinorUnitsSummary("0", "zł")).toBe("0 zł");
    expect(formatMinorUnitsSummary("-100", "EUR")).toBe("−1 EUR");
    expect(formatMinorUnitsSummary("-101", "EUR")).toBe("−1 EUR");
    expect(formatMinorUnitsSummary("-99", "PLN")).toBe("0 PLN");
    expect(formatMinorUnitsSummary("199", "PLN")).toBe("1 PLN");
    expect(formatMinorUnits("11453", "PLN")).toBe("114,53 PLN");
    expect(formatMinorUnits("100", "PLN")).toBe("1,00 PLN");
  });
});

it("keeps editable values lossless without unnecessary decimal zeroes", () => {
  expect(formatEditableMinorUnits("0")).toBe("0");
  expect(formatEditableMinorUnits("1500000")).toBe("15000");
  expect(formatEditableMinorUnits("11453")).toBe("114,53");
  expect(formatEditableMinorUnits("-5")).toBe("-0,05");
  expect(formatEditableMinorUnits("900719925474099312")).toBe("9007199254740993,12");
});

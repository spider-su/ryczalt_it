import { describe, expect, it, vi } from "vitest";
vi.mock("expo-file-system/legacy", () => ({ documentDirectory: "file:///test/" }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
import { accountingFactsForMonth, applyTaxSettings, resolveLegacyTaxSettings, settingsForMonth, type TaxSettings } from "./taxSettings";
const version = (month: string, social: string): TaxSettings => ({
  effectiveFrom: month, ryczaltRate: "12", vatPayer: true, settlement: "monthly",
  priorYearRevenueMinor: "10000000", openingVatMinor: "0",
  paidZusSocialMinor: social, paidZusHealthMinor: "0",
});
describe("effective-dated tax settings", () => {
  it("applies the newest version forward without changing prior months", () => {
    const first = applyTaxSettings([], version("2026-01","100"));
    const next = applyTaxSettings(first, version("2026-06","200"));
    expect(settingsForMonth(next,"2026-05")?.paidZusSocialMinor).toBe("100");
    expect(settingsForMonth(next,"2026-06")?.paidZusSocialMinor).toBe("200");
    expect(settingsForMonth(next,"2026-12")?.paidZusSocialMinor).toBe("200");
  });
  it("does not carry a monthly payment or opening VAT balance into future months", () => {
    const history = [version("2026-01", "100")];
    expect(settingsForMonth(history, "2026-02")?.ryczaltRate).toBe("12");
    expect(accountingFactsForMonth(history, "2026-01")?.paidZusSocialMinor).toBe("100");
    expect(accountingFactsForMonth(history, "2026-02")).toBeNull();
  });
  it("reads legacy January and November 2026 versions without mutating either", () => {
    const january = version("2026-01", "100");
    const november = version("2026-11", "200");
    const originals = JSON.stringify([january, november]);
    const history = resolveLegacyTaxSettings([january, november]);
    expect(history).toHaveLength(2);
    expect(history.map(item => item.effectiveFrom)).toEqual(["2026-01", "2026-11"]);
    expect(settingsForMonth(history, "2026-10")?.paidZusSocialMinor).toBe("100");
    expect(settingsForMonth(history, "2026-11")?.paidZusSocialMinor).toBe("200");
    expect(settingsForMonth(history, "2026-12")?.paidZusSocialMinor).toBe("200");
    expect(settingsForMonth(history, "2026-01")).toMatchObject({
      jdgActive: true, qualifyingUop: false, voluntarySickness: false,
    });
    expect(JSON.stringify([january, november])).toBe(originals);
    expect(january.jdgActive).toBeUndefined();
    expect(november.jdgActive).toBeUndefined();
  });
  it("inherits explicit prior insurance choices but respects explicit false and new UoP setting", () => {
    const january = { ...version("2026-01", "100"), jdgActive: true, qualifyingUop: false, voluntarySickness: true };
    const june = { ...version("2026-06", "100"), qualifyingUop: true };
    const november = version("2026-11", "200");
    const history = resolveLegacyTaxSettings([november, june, january]);
    expect(settingsForMonth(history, "2026-05")?.voluntarySickness).toBe(true);
    expect(settingsForMonth(history, "2026-06")).toMatchObject({
      jdgActive: true, qualifyingUop: true, voluntarySickness: false,
    });
    expect(settingsForMonth(history, "2026-11")?.qualifyingUop).toBe(true);
    expect(settingsForMonth(history, "2026-11")?.voluntarySickness).toBe(false);
  });
  it("does not invent settings for months before initial configuration", () => {
    expect(settingsForMonth([version("2026-08","0")],"2026-07")).toBeNull();
  });
  it("rejects incomplete accounting facts", () => {
    expect(() => applyTaxSettings([], {...version("2026-01","0"),openingVatMinor:""})).toThrow();
  });
});

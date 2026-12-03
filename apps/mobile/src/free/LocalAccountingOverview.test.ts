import { describe, expect, it, vi } from "vitest";
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock("expo-file-system/legacy", () => ({ documentDirectory: "file:///test/" }));
vi.mock("react-native", () => ({ Platform: { OS: "android" }, StyleSheet: { create: (x: unknown) => x } }));
vi.mock("react-native-safe-area-context", () => ({}));
vi.mock("@expo/vector-icons", () => ({ Ionicons: vi.fn() }));
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: vi.fn(() => null) }));
vi.mock("./correctionLinks", () => ({ loadCorrectionLinks: vi.fn() }));
vi.mock("./jsonInvoiceLedger", () => ({ readInvoiceLedger: vi.fn() }));
vi.mock("./synchronizeKsefHistory", () => ({ synchronizeKsefHistory: vi.fn() }));
vi.mock("./taxSettings", () => ({ loadTaxSettings: vi.fn(), settingsForMonth: vi.fn() }));
vi.mock("./monthlyTaxFacts", () => ({ loadMonthlyTaxFacts: vi.fn() }));
vi.mock("./monthlyInvoiceReview", () => ({ loadMonthInvoiceReviews: vi.fn() }));
vi.mock("./supplierVatStorage", () => ({ loadSupplierVatRules: vi.fn() }));
vi.mock("expo-network", () => ({ useNetworkState: vi.fn() }));
vi.mock("./ksefCredentials", () => ({ loadKsefCredentialMetadata: vi.fn() }));
vi.mock("./synchronizeKsefMonth", () => ({ synchronizeKsefMonth: vi.fn() }));
vi.mock("./MonthPaymentStatus", () => ({ MonthPaymentStatus: vi.fn() }));
vi.mock("./manualInvoiceStorage", () => ({ readManualInvoices: vi.fn(), saveManualInvoice: vi.fn() }));
import { monthOffset } from "./LocalAccountingOverview";

describe("invoice and tax month history boundary", () => {
  it("stops at January 2026", () => {
    expect(monthOffset("2026-01", -1)).toBe("2026-01");
    expect(monthOffset("2026-01", -12)).toBe("2026-01");
    expect(monthOffset("2026-02", -1)).toBe("2026-01");
  });
  it("allows all later months", () => {
    expect(monthOffset("2026-12", 1)).toBe("2027-01");
    expect(monthOffset("2027-01", -1)).toBe("2026-12");
  });
});

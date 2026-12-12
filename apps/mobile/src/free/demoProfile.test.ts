import { describe, expect, it, vi } from "vitest";

// Keep the real tax engine and settings logic; stub only the native storage boundary.
vi.mock("expo-file-system/legacy", () => ({ documentDirectory: "file:///test/" }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));

import { DEMO_NIP, demoFixtures, demoSettings } from "./demoProfile";
import { validNip } from "./nip";
import { mergeKsefInvoices } from "./invoiceLedger";
import { validateManual } from "./manualInvoices";
import { estimateCompleteTaxes } from "./completeTaxEstimate";

describe("standalone demo", () => {
  it("uses an invalid registry NIP and valid isolated invoice fixtures", () => {
    expect(validNip(DEMO_NIP)).toBe(false);
    const {ledger,manual}=demoFixtures("2026-03");
    expect(mergeKsefInvoices({taxpayerNip:DEMO_NIP,invoices:[]},ledger.invoices).invoices).toHaveLength(7);
    expect(manual.map(validateManual)).toHaveLength(3);
    expect(Object.keys(ledger.synchronizedMonths ?? {})).toHaveLength(3);
  });
  it("calculates taxes using the existing engine", () => {
    const {ledger,manual}=demoFixtures("2026-01");
    const result=estimateCompleteTaxes({...ledger,manualInvoices:manual},[demoSettings],"2026-01",
      {"2026-01":{month:"2026-01",openingVatMinor:"0",paidZusSocialMinor:"0",paidZusHealthMinor:"0"}});
    expect(result.missing).toEqual([]);
    expect(result.pitPayablePln).toBe("2988");
    expect(result.vatPayablePln).toBe("4347");
    expect(result.zusPayableMinor).toBe("328333");
    expect(result.breakdown?.recognizedRevenueMinor).toBe("2490000");
  });
});

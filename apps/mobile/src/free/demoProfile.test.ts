import { describe, expect, it } from "vitest";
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
    expect(result.pitPayablePln).toBeDefined();
    expect(result.vatPayablePln).toBeDefined();
    expect(result.zusPayableMinor).toBeDefined();
  });
});

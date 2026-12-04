import { describe, expect, it } from "vitest";
import { summarizeKsefMonth } from "./monthlyInvoiceSummary";
import type { KsefInvoice } from "./invoiceLedger";
const base: KsefInvoice = {
  source: "ksef", taxpayerNip: "8133703437", ksefId: "1", direction: "issued",
  kind: "standard", issueDate: "2026-11-10", currency: "PLN",
  netMinor: "10000", vatMinor: "2300", grossMinor: "12300", classification: "taxable",
};
describe("KSeF monthly invoice facts", () => {
  it("shows only one consolidated invoice with signed correction amounts", () => {
    const result = summarizeKsefMonth({ taxpayerNip: base.taxpayerNip, invoices: [
      base, { ...base, ksefId: "2", kind: "correction", correctionOf: "1", correctionAmountMode: "delta", netMinor: "-2000", vatMinor: "-460", grossMinor: "-2460" },
    ] }, "2026-11");
    expect(result.issuedNetPlnMinor).toBe("8000");
    expect(result.issuedVatPlnMinor).toBe("1840");
    expect(result.issuedCount).toBe(1);
  });
  it("does not invent PLN totals for foreign currency", () => {
    const result = summarizeKsefMonth({ taxpayerNip: base.taxpayerNip, invoices: [
      { ...base, currency: "EUR" },
    ] }, "2026-11");
    expect(result.issuedNetPlnMinor).toBeNull();
    expect(result.foreignCurrencyCount).toBe(1);
  });
  it("does not mix months or received invoices into sales", () => {
    const result = summarizeKsefMonth({ taxpayerNip: base.taxpayerNip, invoices: [
      base, { ...base, ksefId: "2", direction: "received" },
      { ...base, ksefId: "3", issueDate: "2026-10-01" },
    ] }, "2026-11");
    expect(result.issuedCount).toBe(1);
    expect(result.receivedCount).toBe(1);
  });
});

it("keeps September and October sales separate after October corrections", () => {
  const sep: KsefInvoice = {...base, ksefId:"SEP", issueDate:"2026-10-15", saleDate:"2026-09-30", netMinor:"3000000", vatMinor:"690000", grossMinor:"3690000"};
  const oct: KsefInvoice = {...sep,ksefId:"OCT",issueDate:"2026-10-30",saleDate:"2026-10-30"};
  const correction = (id:string, root:KsefInvoice):KsefInvoice => ({...root,ksefId:id,kind:"correction",issueDate:"2026-10-31",correctionOf:root.ksefId,correctionAmountMode:"delta",netMinor:"-250000",vatMinor:"-57500",grossMinor:"-307500"});
  const ledger={taxpayerNip:base.taxpayerNip,invoices:[sep,oct,correction("C1",sep),correction("C2",oct)]};
  for(const month of ["2026-09","2026-10"]) {
    const result=summarizeKsefMonth(ledger,month);
    expect(result.issuedCount).toBe(1);
    expect(result.issuedGrossPlnMinor).toBe("3382500");
  }
  expect(summarizeKsefMonth(ledger,"2026-11").issuedCount).toBe(0);
});
it("uses a corrected sale date and preserves purchase issue month",()=>{
  const original:KsefInvoice={...base,issueDate:"2026-10-15",saleDate:"2026-10-01"};
  const corrected:KsefInvoice={...original,ksefId:"C",kind:"correction",correctionOf:original.ksefId,correctionAmountMode:"delta",correctedSaleDate:"2026-09-30",netMinor:"0",vatMinor:"0",grossMinor:"0"};
  const purchase:KsefInvoice={...original,ksefId:"P",direction:"received",saleDate:"2026-09-30"};
  const ledger={taxpayerNip:base.taxpayerNip,invoices:[original,corrected,purchase]};
  expect(summarizeKsefMonth(ledger,"2026-09").issuedCount).toBe(1);
  expect(summarizeKsefMonth(ledger,"2026-10").issuedCount).toBe(0);
  expect(summarizeKsefMonth(ledger,"2026-10").receivedCount).toBe(1);
});

it("uses reviewed PLN amounts for a foreign-currency invoice",()=>{
 const invoice:KsefInvoice={...base,currency:"EUR"};
 const ledger={taxpayerNip:base.taxpayerNip,invoices:[invoice]};
 expect(summarizeKsefMonth(ledger,"2026-11",{},{"1":{ksefId:"1",direction:"issued",accountingMonth:"2026-11",bookedNetPlnMinor:"42500",bookedVatPlnMinor:"9775"}})).toMatchObject({issuedNetPlnMinor:"42500",issuedGrossPlnMinor:"52275"});
});

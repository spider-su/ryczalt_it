import { describe,expect,it,vi } from "vitest";
vi.mock("expo-file-system/legacy",()=>({documentDirectory:"file:///test/"}));
vi.mock("react-native",()=>({Platform:{OS:"android"}}));
import { estimateCompleteTaxes } from "./completeTaxEstimate";
import type { InvoiceLedger,KsefInvoice } from "./invoiceLedger";
import type { TaxSettings } from "./taxSettings";
import type { InvoiceReview } from "./monthlyInvoiceReview";
const nip="8133703437";
const cfg:TaxSettings={effectiveFrom:"2026-01",ryczaltRate:"12",vatPayer:true,settlement:"monthly",
 priorYearRevenueMinor:"0",openingVatMinor:"0",paidZusSocialMinor:"0",paidZusHealthMinor:"0",
 jdgActive:true,qualifyingUop:false,voluntarySickness:false};
const invoice=(month:string):KsefInvoice=>({ksefId:"ID-"+month,taxpayerNip:nip,
 direction:"issued",kind:"standard",issueDate:month+"-01",currency:"PLN",
 grossMinor:"1230000",netMinor:"1000000",vatMinor:"230000",classification:"taxable",source:"ksef"});
const ledger:InvoiceLedger={taxpayerNip:nip,invoices:[invoice("2026-01"),invoice("2026-02")],
 synchronizedMonths:{"2026-01":"2026-02-01T10:00:00Z","2026-02":"2026-03-01T10:00:00Z"}};
const feb={month:"2026-02",openingVatMinor:"0",paidZusSocialMinor:"0",paidZusHealthMinor:"0"};
const facts = { "2026-01": { ...feb, month: "2026-01" }, "2026-02": feb };
const reviews:Record<string,InvoiceReview>={
 "ID-2026-01":{ksefId:"ID-2026-01",direction:"issued",accountingMonth:"2026-01"},
 "ID-2026-02":{ksefId:"ID-2026-02",direction:"issued",accountingMonth:"2026-02"},
};
describe("sequential offline PIT VAT ZUS integration",()=>{
 it("identifies which prior foreign currency invoice prevents calculation",()=>{
  const foreign={...invoice("2026-01"), ksefId:"FX-2026-01",currency:"EUR"};
  const blocked=estimateCompleteTaxes({...ledger,invoices:[...ledger.invoices,foreign]},
    [cfg],"2026-02",facts,reviews);
  expect(blocked.missing[0]).toContain("FX-2026-01");
  const approved={ksefId:foreign.ksefId,direction:"issued" as const,accountingMonth:"2026-01",
    bookedNetPlnMinor:"420000",bookedVatPlnMinor:"0"};
  const ready=estimateCompleteTaxes({...ledger,invoices:[...ledger.invoices,foreign]},
    [cfg],"2026-02",facts,{...reviews,[foreign.ksefId]:approved});
  expect(ready.missing).toEqual([]);
 });

 it("automatically calculates unreviewed KSeF purchases at 100% VAT",()=>{
  const purchase={...invoice("2026-01"),ksefId:"PUR-100",direction:"received" as const,vatMinor:"10000"};
  const result=estimateCompleteTaxes({...ledger,invoices:[...ledger.invoices,purchase]},[cfg],"2026-02",facts,{});
  expect(result.missing).toEqual([]);
  expect(result.vatPayablePln).toBe("2300");
 });
 it("applies saved 50% VAT for vehicle suppliers and full VAT for others",()=>{
  const vehicle={...invoice("2026-02"),ksefId:"PUR-AUTO",direction:"received" as const,vatMinor:"10000",
    sellerNip:"1111111111",sellerName:"Vehicle supplier"};
  const other={...invoice("2026-02"),ksefId:"PUR-OTHER",direction:"received" as const,vatMinor:"10000",
    sellerNip:"2222222222",sellerName:"Other supplier"};
  const rules={ "1111111111":{supplierNip:"1111111111",supplierName:"Vehicle supplier",category:"vehicle" as const} };
  const result=estimateCompleteTaxes({...ledger,invoices:[...ledger.invoices,vehicle,other]},[cfg],"2026-02",facts,{},rules);
  expect(result.missing).toEqual([]);
  expect(result.vatPayablePln).toBe("2150");
 });
 it("uses only the final corrected amount in PIT and VAT, not original plus a separate invoice",()=>{
  const correction:KsefInvoice={...invoice("2026-01"),ksefId:"CORR-01",kind:"correction",
   correctionOf:"ID-2026-01",correctionAmountMode:"delta",issueDate:"2026-02-15",
   netMinor:"-200000",vatMinor:"-46000",grossMinor:"-246000"};
  const updatedLedger={...ledger,invoices:[...ledger.invoices,correction]};
  const stale=estimateCompleteTaxes(updatedLedger,[cfg],"2026-01",{"2026-01":facts["2026-01"]},reviews);
  expect(stale.missing[0]).toContain("Zatwierdź");
  const reviewed={...reviews,["ID-2026-01"]:{...reviews["ID-2026-01"]!,approvedThroughKsefId:"CORR-01"}};
  const revised=estimateCompleteTaxes(updatedLedger,[cfg],
    "2026-01",{"2026-01":facts["2026-01"]},reviewed);
  expect(revised.missing).toEqual([]);
  expect(revised.pitPayablePln).toBe("960");
  expect(revised.vatPayablePln).toBe("1840");
 });
 it("blocks tax computation when a correction cannot be matched to the original",()=>{
  const correction:KsefInvoice={...invoice("2026-01"),ksefId:"ORPHAN",kind:"correction",
   issueDate:"2026-02-15",netMinor:"-200000",vatMinor:"-46000",grossMinor:"-246000"};
  const revised=estimateCompleteTaxes({...ledger,invoices:[...ledger.invoices,correction]},[cfg],
    "2026-01",{"2026-01":facts["2026-01"]},reviews);
  expect(revised.pitPayablePln).toBeUndefined();
  expect(revised.missing[0]).toContain("ORPHAN");
 });
 it("uses legacy January settings without new ZUS flags and does not ask to configure again",()=>{
  const legacy:TaxSettings={...cfg};
  delete legacy.jdgActive;
  delete legacy.qualifyingUop;
  delete legacy.voluntarySickness;
  const result=estimateCompleteTaxes(ledger,[legacy],"2026-02",{"2026-02":feb},reviews);
  expect(result.missing).toEqual([]);
  expect(result.pitPayablePln).toBe("1200");
  expect(result.zusPayableMinor).toBe("228664");
 });
 it("starts at Jan 2026 and uses explicit paid history",()=>{
  const result=estimateCompleteTaxes(ledger,[cfg],"2026-02",facts,reviews);
  expect(result.missing).toEqual([]);
  expect(result.pitPayablePln).toBe("1200");
  expect(result.vatPayablePln).toBe("2300");
  expect(result.zusPayableMinor).toBe("228664");

 });
 it("carries excess deductible purchase VAT from January into February",()=>{
  const received={...invoice("2026-01"),ksefId:"IN-2026-01",direction:"received" as const,vatMinor:"500000"};
  const receiptReview={ksefId:received.ksefId,direction:"received" as const,accountingMonth:"2026-01",deductibleVatMinor:"500000"};
  const result=estimateCompleteTaxes({...ledger,invoices:[...ledger.invoices,received]},[cfg],"2026-02",facts,{...reviews,[received.ksefId]:receiptReview});
  expect(result.missing).toEqual([]);
  expect(result.vatPayablePln).toBe("0");
  expect(result.vatCarryForwardPln).toBe("400");
 });
 it("shows zero PIT and VAT for a verified empty month, preserves opening credit and calculates ZUS", () => {
  const result = estimateCompleteTaxes({...ledger, invoices: []}, [{...cfg, openingVatMinor: "25000"}], "2026-01", {});
  expect(result).toMatchObject({ missing: [], pitPayablePln: "0", vatPayablePln: "0", vatCarryForwardPln: "250", zusPayableMinor: "228664" });
 });
 it("blocks missing KSeF history instead of inventing zero invoices",()=>{
  const result=estimateCompleteTaxes({...ledger,synchronizedMonths:{"2026-02":"2026-03-01T10:00:00Z"}},[cfg],"2026-02",facts,reviews);
  expect(result.pitPayablePln).toBeUndefined();
  expect(result.missing[0]).toContain("2026-01");
 });

 it("assumes prior months were paid without requiring a month-by-month form",()=>{
  const result=estimateCompleteTaxes(ledger,[cfg],"2026-02",{},reviews);
  expect(result.missing).toEqual([]);
  expect(result.assumptions).toHaveLength(2);
  expect(result.assumptions?.[0]).toContain("2026-01");
  expect(result.pitPayablePln).toBeDefined();
  expect(result.vatPayablePln).toBe("2300");
 });
 it("prefers actual historical ZUS payments to inferred contributions",()=>{
  const estimated=estimateCompleteTaxes(ledger,[cfg],"2026-02",{},reviews);
  const actual=estimateCompleteTaxes(ledger,[cfg],"2026-02",facts,reviews);
  expect(actual.assumptions).toEqual([]);
  expect(estimated.pitPayablePln).not.toBe(actual.pitPayablePln);
 });
 it("still requires explicit paid facts for a current month",()=>{
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-02-10T12:00:00Z"));
    const result=estimateCompleteTaxes(ledger,[cfg],"2026-02",{"2026-01":facts["2026-01"]},reviews);
    expect(result.missing[0]).toContain("zapłacone składki");
  } finally { vi.useRealTimers(); }
 });
});

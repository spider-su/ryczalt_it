import { describe,expect,it,vi } from "vitest";
vi.mock("expo-file-system/legacy",()=>({documentDirectory:"file:///test/"}));
vi.mock("react-native",()=>({Platform:{OS:"android"}}));
import { estimateCompleteTaxes, paymentLiability, estimateTaxHistory } from "./completeTaxEstimate";
import type { InvoiceLedger,KsefInvoice } from "./invoiceLedger";
import type { TaxSettings } from "./taxSettings";
import type { InvoiceReview } from "./monthlyInvoiceReview";
import { upcomingPayments } from "./upcomingPayments";
import { paymentDifferences } from "./monthlyPaymentStatus";
const nip="8133703437";
const cfg:TaxSettings={effectiveFrom:"2026-01",ryczaltRate:"12",vatPayer:true,settlement:"monthly",
 priorYearRevenueMinor:"1000000",openingVatMinor:"0",paidZusSocialMinor:"0",paidZusHealthMinor:"0",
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
 it("automatically uses same-period correction and ignores stale monetary overrides",()=>{
  const correction:KsefInvoice={...invoice("2026-01"),ksefId:"CORR-01",kind:"correction",
   correctionOf:"ID-2026-01",correctionAmountMode:"delta",issueDate:"2026-01-15",
   netMinor:"-200000",vatMinor:"-46000",grossMinor:"-246000"};
  const updatedLedger={...ledger,invoices:[...ledger.invoices,correction]};
  const automatic=estimateCompleteTaxes(updatedLedger,[cfg],"2026-01",facts);
  const reviewed={...reviews,["ID-2026-01"]:{...reviews["ID-2026-01"]!,approvedThroughKsefId:"ID-2026-01",
    bookedNetPlnMinor:"8888888",bookedVatPlnMinor:"9999999"}};
  const revised=estimateCompleteTaxes(updatedLedger,[cfg],
    "2026-01",{"2026-01":facts["2026-01"]},reviewed);
  expect(revised.missing).toEqual([]);
  expect(revised.pitPayablePln).toBe("960");
  expect(revised.vatPayablePln).toBe("1840");
  expect(revised).toEqual(automatic);
 });
 it("uses independently determined PIT and VAT periods even when the UI combines documents",()=>{
  const correction:KsefInvoice={...invoice("2026-02"),ksefId:"BACK-DATED-VAT",kind:"correction",
   correctionOf:"ID-2026-01",correctionAmountMode:"delta",correctionTiming:"1",
   netMinor:"-200000",vatMinor:"-46000",grossMinor:"-246000"};
  const updated={...ledger,invoices:[...ledger.invoices,correction]};
  const provisional=estimateCompleteTaxes(updated,[cfg],"2026-02",facts);
  expect(provisional.provisional).toEqual([expect.stringContaining("BACK-DATED-VAT")]);
  const booked = {...reviews,[correction.ksefId]:{
    ksefId: correction.ksefId, direction:"issued" as const, accountingMonth:"2026-02",
  }};
  expect(estimateCompleteTaxes(updated,[cfg],"2026-01",facts,booked)).toMatchObject({
    missing:[], pitPayablePln:"1200", vatPayablePln:"1840",
  });
  expect(estimateCompleteTaxes(updated,[cfg],"2026-02",facts,booked)).toMatchObject({
    missing:[], pitPayablePln:"960", vatPayablePln:"2300",
  });
  expect(estimateCompleteTaxes(updated,[cfg],"2026-02",facts,booked).provisional).toBeUndefined();
 });
 it("uses a verified date-only correction to move the original's booking",()=>{
  const correction: KsefInvoice = {...invoice("2026-02"), ksefId:"DATE-ONLY", kind:"correction",
    correctionOf:"ID-2026-01", correctionAmountMode:"delta", correctedSaleDate:"2026-02-01",
    netMinor:"0", vatMinor:"0", grossMinor:"0"};
  const updated = {...ledger, invoices:[...ledger.invoices,correction]};
  expect(estimateCompleteTaxes(updated,[cfg],"2026-01",facts)).toMatchObject({ missing:[],pitPayablePln:"0",vatPayablePln:"0" });
  expect(estimateCompleteTaxes(updated,[cfg],"2026-02",facts)).toMatchObject({ missing:[],pitPayablePln:"2400",vatPayablePln:"4600" });
 });
 it("reports a changed paid-month liability from the same estimates the UI uses",()=>{
  const derive = (value: ReturnType<typeof estimateCompleteTaxes>) => ({
    pit:(BigInt(value.pitPayablePln!) * 100n).toString(),
    vat:(BigInt(value.vatPayablePln!) * 100n).toString(),zus:value.zusPayableMinor!,
  });
  const marked = derive(estimateCompleteTaxes(ledger,[cfg],"2026-01",facts));
  const correction: KsefInvoice = {...invoice("2026-01"), ksefId:"PAID-CHANGE",kind:"correction",
    correctionOf:"ID-2026-01",correctionAmountMode:"delta",issueDate:"2026-01-20",
    netMinor:"-100000",vatMinor:"-23000",grossMinor:"-123000"};
  const changed = derive(estimateCompleteTaxes({...ledger,invoices:[...ledger.invoices,correction]},[cfg],"2026-01",facts));
  expect(paymentDifferences(marked,changed)).toEqual([{key:"pit",minor:"-12000"},{key:"vat",minor:"-23000"}]);
 });
 it("recalculates corrected purchase VAT with the original supplier rule instead of an old fixed deduction",()=>{
  const original: KsefInvoice = {...invoice("2026-01"),ksefId:"VEHICLE-COST",direction:"received",sellerNip:"2222222222"};
  const correction: KsefInvoice = {...original,ksefId:"VEHICLE-KOR",kind:"correction", correctionOf:original.ksefId,
    correctionAmountMode:"delta",issueDate:"2026-01-14",netMinor:"-200000",vatMinor:"-46000",grossMinor:"-246000"};
  const updated={...ledger,invoices:[...ledger.invoices,original,correction]};
  const stale = {[original.ksefId]:{ksefId:original.ksefId,direction:"received" as const,
    accountingMonth:"2026-01",deductibleVatMinor:"230000"}};
  const rules={"2222222222":{supplierNip:"2222222222",supplierName:"Synthetic",category:"vehicle" as const}};
  expect(estimateCompleteTaxes(updated,[cfg],"2026-01",facts,stale,rules)).toMatchObject({missing:[],vatPayablePln:"1380"});
 });
 it("requires an independent verified PLN conversion for a foreign-currency delta",()=>{
  const original = {...invoice("2026-01"), currency:"EUR", vatPlnMinor:"920000"};
  const correction: KsefInvoice = {...original, ksefId:"EUR-DELTA", issueDate:"2026-01-15",
    kind:"correction", correctionOf:original.ksefId, correctionAmountMode:"delta",
    netMinor:"-100000", vatMinor:"-23000", grossMinor:"-123000", vatPlnMinor:"-92000"};
  const updated={...ledger,invoices:[original,correction]};
  const booked: Record<string,InvoiceReview> = {[original.ksefId]:{...reviews[original.ksefId]!,
    sourceAmounts:true,bookedNetPlnMinor:"4000000",bookedVatPlnMinor:"920000"}};
  expect(estimateCompleteTaxes(updated,[cfg],"2026-01",facts,booked).missing[0]).toContain("EUR-DELTA");
  booked[correction.ksefId] = {ksefId:correction.ksefId,direction:"issued",sourceAmounts:true,
    accountingMonth:"2026-01",bookedNetPlnMinor:"-400000",bookedVatPlnMinor:"-92000"};
  expect(estimateCompleteTaxes(updated,[cfg],"2026-01",facts,booked)).toMatchObject({
    missing:[],pitPayablePln:"4320",vatPayablePln:"8280",
  });
 });
 it("blocks tax computation when a correction cannot be matched to the original",()=>{
  const correction:KsefInvoice={...invoice("2026-01"),ksefId:"ORPHAN",kind:"correction",
   issueDate:"2026-02-15",netMinor:"-200000",vatMinor:"-46000",grossMinor:"-246000"};
  const revised=estimateCompleteTaxes({...ledger,invoices:[...ledger.invoices,correction]},[cfg],
    "2026-01",{"2026-01":facts["2026-01"]},reviews);
  expect(revised.pitPayablePln).toBeUndefined();
  expect(revised.missing[0]).toContain("ORPHAN");
 });
 it("keeps an earlier month available when the earliest possible impact is later",()=>{
  const correction: KsefInvoice = {...invoice("2026-09"), ksefId:"LATER-ORPHAN", kind:"correction",
    correctionOf:"MISSING", correctedIssueDate:"2026-07-02", correctionAmountMode:"delta"};
  expect(estimateCompleteTaxes({...ledger,invoices:[...ledger.invoices,correction]},[cfg],"2026-02",facts).missing).toEqual([]);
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
  expect(result.zusPayableMinor).toBe("228664");
  expect(result.vatPayablePln).toBeUndefined();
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
    expect(result).toMatchObject({vatPayablePln:"2300",zusPayableMinor:"228664",independentZus:true,vatOnly:true});
    expect(result.pitPayablePln).toBeUndefined();
  } finally { vi.useRealTimers(); }
 });
});

describe("reconcile KSeF-only history with verified revenue", () => {
  const uop = {...cfg, qualifyingUop:true, priorYearRevenueMinor:"10000000"};
  const highUop = {...uop, priorYearRevenueMinor:"50000000"};
  const months = Array.from({length:11}, (_,i) => "2026-" + String(i+1).padStart(2,"0"));
  const coverage = Object.fromEntries(months.map(m => [m, "2026-11-30T12:00:00Z"]));
  const sale = (month:string, net:bigint):KsefInvoice => ({
    ...invoice(month), netMinor:net.toString(), vatMinor:(net*23n/100n).toString(),
    grossMinor:(net*123n/100n).toString(),
  });
  const historical:InvoiceLedger = {taxpayerNip:nip, synchronizedMonths:coverage,
    invoices:[sale("2026-07",4900000n),sale("2026-08",5900000n),sale("2026-09",2750000n),
      sale("2026-10",2750000n),sale("2026-11",2625000n),
      {...invoice("2026-10"),ksefId:"PUR-OCT",direction:"received",vatMinor:"25300"}]};
  const paid = (month:string, confirmedRevenueMinor?:string, paidZusHealthMinor="149504") => ({
    month, openingVatMinor:"0",paidZusSocialMinor:"0",paidZusHealthMinor,
    ...(confirmedRevenueMinor === undefined ? {} : {confirmedRevenueMinor}),
  });
  it("uses verified total revenue rather than adding it to KSeF, crosses the threshold and preserves VAT",()=>{
    const known = Object.fromEntries(months.map(m => [m, paid(m, undefined,"83058")]));
    const before = estimateCompleteTaxes(historical,[uop],"2026-10",known);
    expect(before).toMatchObject({pitPayablePln:"3250",vatPayablePln:"6072",zusPayableMinor:"83058"});
    const reconciled = {...known, ...Object.fromEntries(months.slice(0,6).map(m => [m,paid(m,"6200000")])),
      "2026-07":paid("2026-07","4900000"), "2026-10":paid("2026-10","2750000")};
    const result = estimateCompleteTaxes(historical,[highUop,{...highUop,effectiveFrom:"2026-08"}],"2026-10",reconciled);
    expect(result).toMatchObject({missing:[],pitPayablePln:"3210",vatPayablePln:"6072",zusPayableMinor:"149504",
      breakdown:{ksefRevenueMinor:"2750000",recognizedRevenueMinor:"2750000",ytdRevenueMinor:"53500000",
        healthBand:"HIGH",healthPaidMinor:"149504",healthDeductionMinor:"74752"}});
    expect(estimateCompleteTaxes(historical,[highUop],"2026-11",{...reconciled,"2026-11":paid("2026-11")})).
      toMatchObject({pitPayablePln:"3060",zusPayableMinor:"149504"});
  });
  it("does not suppress newer KSeF revenue when a confirmed total is stale",()=>{
    const result=estimateCompleteTaxes(historical,[uop],"2026-10",
      {...Object.fromEntries(months.map(m=>[m,paid(m,undefined,"83058")])),
       "2026-10":paid("2026-10","1000000")});
    expect(result.breakdown?.recognizedRevenueMinor).toBe("2750000");
    expect(result.provisional).toEqual([expect.stringContaining("2026-10")]);
    expect(result.vatPayablePln).toBe("6072");
  });
});

describe("standalone prior-year ZUS estimate", () => {
  it.each([
    ["0", "149504", "defaultHigh"],
    ["50000000", "149504", "priorYear"],
    ["30000000", "83058", "priorYear"],
    ["6000001", "83058", "priorYear"],
    ["6000000", "49835", "priorYear"],
  ])("prior year %s selects monthly health %s without using incomplete YTD", (prior, expected, source) => {
    const result = estimateCompleteTaxes(ledger, [{...cfg, qualifyingUop:true, priorYearRevenueMinor:prior}],
      "2026-02", facts);
    expect(result).toMatchObject({missing:[], zusPayableMinor:expected, vatPayablePln:"2300",
      breakdown:{healthBandSource:source, healthDueMinor:expected, healthPaidMinor:"0"}});
  });
  it("uses the high-band estimate for historical inferred payments and preserves explicit paid amounts", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
      const settings = {...cfg, qualifyingUop:true, priorYearRevenueMinor:"50000000"};
      const estimated = estimateCompleteTaxes(ledger,[settings],"2026-02",{});
      expect(estimated).toMatchObject({zusPayableMinor:"149504",breakdown:{healthPaidMinor:"149504",healthDeductionMinor:"74752"}});
      const actual = estimateCompleteTaxes(ledger,[settings],"2026-02",facts);
      expect(actual).toMatchObject({zusPayableMinor:"149504",breakdown:{healthPaidMinor:"0",healthDeductionMinor:"0"}});
    } finally { vi.useRealTimers(); }
  });
});

 describe("payment recording eligibility", () => {
  const complete = {missing: [], pitPayablePln: "100", vatPayablePln: "200", zusPayableMinor: "30000"};
  it("allows explicit recording with historical provisional warnings", () => {
    expect(paymentLiability({...complete, provisional: ["Historical correction review"]})).toEqual({pit:"10000",vat:"20000",zus:"30000"});
  });
  it("does not allow missing inputs or partial amounts", () => {
    expect(paymentLiability({...complete, missing:["Missing coverage"]})).toBeUndefined();
    expect(paymentLiability({...complete, pitPayablePln:undefined})).toBeUndefined();
  });
  it("allows zero liabilities and historical assumptions", () => {
    expect(paymentLiability({missing:[], assumptions:["Historical estimate"], pitPayablePln:"0",vatPayablePln:"0",zusPayableMinor:"0"})).toEqual({pit:"0",vat:"0",zus:"0"});
  });
});

it("uses identical historical PIT amounts in tax details and upcoming payments", () => {
 const history = estimateTaxHistory(ledger,[cfg],"2026-02",facts,reviews);
 const february = history["2026-02"]!;
 const liability = paymentLiability(february)!;
 const reminders = upcomingPayments([{month:"2026-02",estimate:february,marks:{}}],"2026-02",new Date(2026,3,1));
 expect(reminders.find(row=>row.key==="pit")?.amountMinor).toBe(liability.pit);
 expect(february).toEqual(estimateCompleteTaxes(ledger,[cfg],"2026-02",facts,reviews));
});

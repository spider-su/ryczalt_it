import { describe,expect,it } from "vitest";
import type { KsefInvoice } from "./invoiceLedger";
import { projectEffectiveInvoices } from "./effectiveInvoices";
const base:KsefInvoice={ksefId:"ORIGINAL",taxpayerNip:"8133703437",direction:"issued",kind:"standard",
 issueDate:"2026-01-10",currency:"PLN",netMinor:"100000",vatMinor:"23000",grossMinor:"123000",
 classification:"unclassified",source:"ksef"};
const correct=(id:string,parent:string,day:string,net:string,vat:string):KsefInvoice=>({
 ...base,ksefId:id,kind:"correction",issueDate:day,correctionOf:parent,correctionAmountMode:"delta",
 netMinor:net,vatMinor:vat,grossMinor:(BigInt(net)+BigInt(vat)).toString(),
});
describe("corrected invoice effective projection",()=>{
 it("shows original and sequential corrections as one final invoice with signed amounts",()=>{
  const result=projectEffectiveInvoices([
   correct("C2","C1","2026-03-10","-3000","-690"),base,
   correct("C1","ORIGINAL","2026-02-10","-20000","-4600"),
  ]);
  expect(result.unresolved).toEqual([]);
  expect(result.invoices).toHaveLength(1);
  expect(result.invoices[0]).toMatchObject({
   ksefId:"ORIGINAL",netMinor:"77000",vatMinor:"17710",grossMinor:"94710",
   lastDocumentKsefId:"C2",correctionCount:2,
   sourceKsefIds:["ORIGINAL","C1","C2"],
  });
 });
 it("includes two separate corrections referencing one original",()=>{
  const result=projectEffectiveInvoices([base,correct("C2","ORIGINAL","2026-03-10","-3000","-690"),
    correct("C1","ORIGINAL","2026-02-10","-20000","-4600")]);
  expect(result.unresolved).toEqual([]);
  expect(result.invoices).toHaveLength(1);
  expect(result.invoices[0]?.netMinor).toBe("77000");
 });
 it("does not treat an unlinked correction as independent taxable income",()=>{
  const result=projectEffectiveInvoices([base,correct("C1","MISSING","2026-02-10","-1000","-230")]);
  expect(result.unresolved).toMatchObject([{ksefId:"C1"}]);
  expect(result.invoices).toHaveLength(1);
  expect(result.invoices[0]?.netMinor).toBe("100000");
 });
 it("rejects mismatched direction and currency without subtracting values",()=>{
  const result=projectEffectiveInvoices([base,{...correct("C1","ORIGINAL","2026-02-10","-1000","-230"),currency:"EUR"}]);
  expect(result.unresolved).toHaveLength(1);
  expect(result.invoices[0]?.netMinor).toBe("100000");
 });
 it("applies a verified metadata overlay for corrections imported by an older app version",()=>{
  const legacy={...correct("C1","ORIGINAL","2026-02-10","-1000","-230")};
  delete legacy.correctionOf;
  delete legacy.correctionAmountMode;
  const result=projectEffectiveInvoices([base,legacy],{"C1":"ORIGINAL"});
  expect(result.unresolved).toEqual([]);
  expect(result.invoices).toHaveLength(1);
  expect(result.invoices[0]?.netMinor).toBe("99000");
  expect(legacy.correctionOf).toBeUndefined();
 });
 it("leaves all immutable source invoice records unchanged",()=>{
  const source=[base,correct("C1","ORIGINAL","2026-02-10","-1000","-230")];
  const snapshot=JSON.stringify(source);
  projectEffectiveInvoices(source);
  expect(JSON.stringify(source)).toBe(snapshot);
 });
});

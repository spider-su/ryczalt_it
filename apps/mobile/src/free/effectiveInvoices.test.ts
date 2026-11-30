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
 it("combines positive, negative and zero corrections through a full cancellation",()=>{
  const documents=[correct("C2","C1","2026-03-10","-120000","-27600"),
    correct("C3","C2","2026-03-10","0","0"),base,
    correct("C1","ORIGINAL","2026-02-10","20000","4600")];
  const projected=projectEffectiveInvoices(documents);
  expect(projected.unresolved).toEqual([]);
  expect(projected.invoices).toMatchObject([{ksefId:"ORIGINAL",netMinor:"0",vatMinor:"0",
    grossMinor:"0",correctionCount:3,sourceKsefIds:["ORIGINAL","C1","C2","C3"]}]);
 });
 it("keeps a foreign-currency chain visible when optional converted VAT is missing on one delta",()=>{
  const projected=projectEffectiveInvoices([{...base,currency:"EUR",vatPlnMinor:"92000"},
    {...correct("C1","ORIGINAL","2026-02-10","-1000","-230"),currency:"EUR"}]);
  expect(projected.unresolved).toEqual([]);
  expect(projected.invoices[0]).toMatchObject({grossMinor:"121770",vatPlnMinor:undefined});
 });
 it("does not project duplicate originals or conflicting correction references",()=>{
  const delta=correct("C1","ORIGINAL","2026-02-10","-1000","-230");
  const duplicate=projectEffectiveInvoices([base,base,delta]);
  expect(duplicate.invoices).toEqual([]);
  expect(duplicate.unresolved).toEqual(expect.arrayContaining([expect.objectContaining({ksefId:base.ksefId})]));
  const conflict=projectEffectiveInvoices([base,delta],{C1:"ANOTHER"});
  expect(conflict.invoices[0]?.grossMinor).toBe(base.grossMinor);
  expect(conflict.unresolved).toEqual([{ksefId:"C1",reason:"Sprzeczne powiązania korekty KSeF"}]);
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

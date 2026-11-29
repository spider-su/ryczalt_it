import { describe, expect, it } from "vitest";
import { resolveInvoicePln } from "./invoicePlnAmounts";
import type { KsefInvoice } from "./invoiceLedger";
import type { InvoiceReview } from "./monthlyInvoiceReview";

const invoice: KsefInvoice = {
  source:"ksef", ksefId:"TEST", taxpayerNip:"8133703437", direction:"issued",
  kind:"standard", currency:"PLN", issueDate:"2026-07-14",
  netMinor:"100000",vatMinor:"23000",grossMinor:"123000",classification:"taxable",
};
const review = (net: string, vat: string): InvoiceReview => ({
  ksefId:"TEST",direction:"issued",accountingMonth:"2026-07",
  bookedNetPlnMinor:net,bookedVatPlnMinor:vat,
});
describe("verified exceptional invoice accounting amounts",()=>{
  it("uses immutable KSeF amounts for ordinary PLN sales",()=>{
    expect(resolveInvoicePln(invoice,undefined,{})).toEqual({net:100000n,vat:23000n,deductibleVat:0n});
  });
  it("does not mistake foreign invoice amounts for PLN",()=>{
    const fx={...invoice,currency:"EUR"};
    expect(resolveInvoicePln(fx,undefined,{})).toBeNull();
    expect(resolveInvoicePln(fx,review("425100","0"),{})).toEqual({
      net:425100n,vat:0n,deductibleVat:0n,
    });
  });
  it("requires signed verified correction deltas",()=>{
    const correction={...invoice,kind:"correction" as const};
    expect(resolveInvoicePln(correction,undefined,{})).toBeNull();
    expect(resolveInvoicePln(correction,review("-20000","-4600"),{})).toEqual({
      net:-20000n,vat:-4600n,deductibleVat:0n,
    });
  });
  it("applies 50% VAT to a corrected vehicle purchase, including negative VAT",()=>{
    const correction={...invoice,direction:"received" as const,kind:"correction" as const,
      sellerNip:"1111111111"};
    const r:InvoiceReview={...review("-20000","-4600"),direction:"received"};
    const rules={"1111111111":{supplierNip:"1111111111",supplierName:"Auto supplier",category:"vehicle" as const}};
    expect(resolveInvoicePln(correction,r,rules)?.deductibleVat).toBe(-2300n);
    expect(resolveInvoicePln(correction,{...r,deductibleVatMinor:"-3000"},rules)?.deductibleVat).toBe(-3000n);
    expect(resolveInvoicePln(correction,{...r,deductibleVatMinor:"3000"},rules)).toBeNull();
  });
});

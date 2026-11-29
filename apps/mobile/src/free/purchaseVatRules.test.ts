import { describe, expect, it } from "vitest";
import { deductiblePurchaseVat, vatCategory, validateSupplierRule } from "./purchaseVatRules";
import type { KsefInvoice } from "./invoiceLedger";
const invoice: KsefInvoice = {
  source:"ksef",ksefId:"test",taxpayerNip:"8133703437",direction:"received",
  kind:"standard",issueDate:"2026-09-16",currency:"PLN",grossMinor:"12300",
  netMinor:"10000",vatMinor:"2301",classification:"unclassified",
  sellerNip:"1111111111",sellerName:"Supplier",
};
describe("automatic purchase VAT deduction", () => {
  it("uses 100% of invoice VAT for general purchases by default", () => {
    expect(deductiblePurchaseVat(invoice, {})).toBe(2301n);
    expect(vatCategory(invoice, {})).toBe("general");
  });
  it("uses 50% for a supplier explicitly classified as vehicle related", () => {
    const rules={ "1111111111":{ supplierNip:"1111111111",supplierName:"Supplier",category:"vehicle" as const } };
    expect(deductiblePurchaseVat(invoice, rules)).toBe(1151n);
    expect(vatCategory(invoice, rules)).toBe("vehicle");
  });
  it("detects fuel from invoice service description, even with general supplier", () => {
    const fuel={...invoice,serviceDescription:"Benzyna bezołowiowa 95"};
    expect(deductiblePurchaseVat(fuel,{})).toBe(1151n);
    expect(vatCategory(fuel,{})).toBe("vehicle");
  });
  it("respects explicitly saved invoice exceptions including zero", () => {
    expect(deductiblePurchaseVat(invoice,{},"0")).toBe(0n);
    expect(deductiblePurchaseVat(invoice,{},"1151")).toBe(1151n);
    expect(() => deductiblePurchaseVat(invoice,{},"2302")).toThrow();
  });
  it("rejects unsupported, invalid, and cross-category states", () => {
    expect(() => deductiblePurchaseVat({...invoice, currency:"EUR"},{})).toThrow();
    expect(() => deductiblePurchaseVat({...invoice,kind:"correction"},{})).toThrow();
    expect(() => deductiblePurchaseVat({...invoice,vatMinor:"-1"},{})).toThrow();
    expect(() => validateSupplierRule({supplierNip:"11",supplierName:"Supplier",category:"general"})).toThrow();
  });
});

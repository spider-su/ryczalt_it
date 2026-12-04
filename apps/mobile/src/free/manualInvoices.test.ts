import {describe,it,expect} from "vitest";
import {monthEnd,parseManualAmount,manualAmounts,validateManual,type ManualInvoice} from "./manualInvoices";
const row:ManualInvoice={source:"manual",id:"manual-test",month:"2026-11",supplier:"EU supplier",vatId:"DE123",number:"1",kind:"service",currency:"EUR",netMinor:"10000",taxDate:"2026-11-30",rateScaled:"42500",rateDate:"2026-11-27",vatRate:23,deduction:100};
describe("manual EU invoices",()=>{
 it("uses month end and exact money",()=>{expect(monthEnd("2026-02")).toBe("2026-02-28");expect(parseManualAmount("100,01")).toBe("10001");});
 it("accounts for output and deductible input VAT independently",()=>{expect(manualAmounts(validateManual(row))).toEqual({net:42500n,output:9775n,input:9775n});expect(manualAmounts({...row,deduction:50}).input).toBe(4888n);});
 it("rejects a future FX quote",()=>{expect(()=>validateManual({...row,rateDate:"2026-11-30"})).toThrow();});
});

import {ksefTaxEntries} from "./ksefTaxEntries";
import {summarizeKsefMonth} from "./monthlyInvoiceSummary";
it("adds domestic and EU B2B sales to revenue, never purchases or deductible VAT",()=>{
 const pl:ManualInvoice={...row,id:"manual-pl",direction:"issued",market:"PL",currency:"PLN",rateScaled:"10000",rateDate:row.taxDate,deduction:0};
 const eu:ManualInvoice={...row,id:"manual-eu",number:"2",direction:"issued",market:"EU",vatRate:0,deduction:0};
 const ledger={taxpayerNip:"1234567890",invoices:[],manualInvoices:[validateManual(pl),validateManual(eu)]};
 expect(manualAmounts(pl)).toEqual({net:10000n,output:2300n,input:0n});
 expect(manualAmounts(eu)).toEqual({net:42500n,output:0n,input:0n});
 expect(ksefTaxEntries(ledger,row.month,{},{},{}).months.get(row.month)).toEqual({revenue:52500n,outputVat:2300n,inputVat:0n});
 expect(summarizeKsefMonth(ledger,row.month)).toMatchObject({issuedCount:2,receivedCount:0,issuedNetPlnMinor:"52500",issuedGrossPlnMinor:"54800"});
});

it("supports recording invoices in later years without enabling unverified tax calculations",()=>{
 expect(monthEnd("2027-02")).toBe("2027-02-28");
 expect(monthEnd("2028-02")).toBe("2028-02-29");
 expect(()=>monthEnd("2025-12")).toThrow();
 expect(validateManual({...row,month:"2027-01",taxDate:"2027-01-31",rateDate:"2027-01-29"}).month).toBe("2027-01");
});

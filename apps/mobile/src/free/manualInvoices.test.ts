import {describe,it,expect} from "vitest";
import {monthEnd,parseManualAmount,manualAmounts,validateManual,type ManualInvoice} from "./manualInvoices";
const row:ManualInvoice={source:"manual",id:"manual-test",month:"2026-11",supplier:"EU supplier",vatId:"DE123",number:"1",kind:"service",currency:"EUR",netMinor:"10000",taxDate:"2026-11-30",rateScaled:"42500",rateDate:"2026-11-27",vatRate:23,deduction:100};
describe("manual EU invoices",()=>{
 it("uses month end and exact money",()=>{expect(monthEnd("2026-02")).toBe("2026-02-28");expect(parseManualAmount("100,01")).toBe("10001");});
 it("accounts for output and deductible input VAT independently",()=>{expect(manualAmounts(validateManual(row))).toEqual({net:42500n,output:9775n,input:9775n});expect(manualAmounts({...row,deduction:50}).input).toBe(4888n);});
 it("rejects a future FX quote",()=>{expect(()=>validateManual({...row,rateDate:"2026-11-30"})).toThrow();});
});

import {describe,it,expect} from "vitest";
import {manualCounterparties,searchManualCounterparties} from "./manualCounterparties";
import type {KsefInvoice} from "./invoiceLedger";
import type {ManualInvoice} from "./manualInvoices";
describe("manual counterparty picker",()=>{
 it("reuses customers, suppliers and manual counterparties by normalized tax ID",()=>{
  const issued={direction:"issued",buyerName:"Customer",buyerNip:"1234567890",issueDate:"2026-01-01"} as KsefInvoice;
  const received={direction:"received",sellerName:"Supplier",sellerNip:"9876543210",issueDate:"2026-01-02"} as KsefInvoice;
  const manual={supplier:"Customer updated",vatId:"PL1234567890",taxDate:"2026-02-01"} as ManualInvoice;
  const eu={supplier:"EU customer",vatId:"DE123456789",taxDate:"2026-02-01"} as ManualInvoice;
  const result=manualCounterparties([issued,received],[manual,eu]);
  expect(result).toHaveLength(3);
  expect(searchManualCounterparties(result,"1234567890")).toEqual([{name:"Customer updated",vatId:"PL1234567890"}]);
  expect(searchManualCounterparties(result,"supplier")).toEqual([{name:"Supplier",vatId:"9876543210"}]);
  expect(searchManualCounterparties(result,"DE123")).toEqual([{name:"EU customer",vatId:"DE123456789"}]);
 });
});

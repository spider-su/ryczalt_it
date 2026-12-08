import {describe,it,expect} from "vitest";
import {monthlyEarnings} from "./monthlyEarnings";
import type {MonthlyInvoiceSummary} from "./monthlyInvoiceSummary";
const summary:MonthlyInvoiceSummary={month:"2026-11",issuedCount:2,receivedCount:8,unclassifiedCount:0,foreignCurrencyCount:0,issuedNetPlnMinor:"3000000",issuedVatPlnMinor:"690000",receivedNetPlnMinor:"400000",receivedVatPlnMinor:"92000",issuedGrossPlnMinor:"3690000",receivedGrossPlnMinor:"492000"};
const taxes={missing:[],pitPayablePln:"3530",vatPayablePln:"5980",zusPayableMinor:"149504"};
describe("invoice based earnings",()=>{
 it("subtracts only tax liabilities and keeps purchases separate",()=>{
  expect(monthlyEarnings(summary,taxes,true)).toMatchObject({remaining:2589496n,totalTax:1100504n,costs:492000n});
 });
 it("does not invent earnings from missing coverage, unresolved tax inputs or foreign currency",()=>{
  expect(monthlyEarnings(summary,taxes,false)).toBeNull();
  expect(monthlyEarnings(summary,{...taxes,missing:["PIT"]},true)).toBeNull();
  expect(monthlyEarnings({...summary,issuedGrossPlnMinor:null},taxes,true)).toBeNull();
 });
 it("does not hide negative results",()=>{
  expect(monthlyEarnings({...summary,issuedGrossPlnMinor:"0"},taxes,true)?.remaining).toBeLessThan(0n);
 });
});

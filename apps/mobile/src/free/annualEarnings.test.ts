import {describe,it,expect} from "vitest";
import {annualEarnings,type AnnualPeriod} from "./annualEarnings";
const period:AnnualPeriod={summary:{month:"2026-01",issuedCount:1,receivedCount:0,unclassifiedCount:0,foreignCurrencyCount:0,issuedNetPlnMinor:"10000",issuedVatPlnMinor:"2300",receivedNetPlnMinor:"0",receivedVatPlnMinor:"0",issuedGrossPlnMinor:"12300",receivedGrossPlnMinor:"0"},tax:{missing:[],pitPayablePln:"12",vatPayablePln:"23",zusPayableMinor:"0"},covered:true};
describe("annual statistics",()=>{
 it("excludes incomplete months instead of treating them as zero",()=>{
 const r=annualEarnings([period,{...period,covered:false,summary:{...period.summary,month:"2026-02"}}]);
 expect(r).toMatchObject({completeCount:1,revenueCount:1,revenue:10000n,remaining:8800n,taxes:3500n,average:8800n});
 expect(r.rows[1]?.earnings).toBeNull();
 });
 it("shows revenue independently of tax availability",()=>{
 const r=annualEarnings([{...period,tax:{missing:["PIT"]}}]);
 expect(r).toMatchObject({completeCount:0,revenueCount:1,revenue:10000n,average:null});
 });
});

it("excludes purchases from annual take-home while reporting them separately",()=>{
 const r=annualEarnings([{...period,summary:{...period.summary,receivedGrossPlnMinor:"2000"}}]);
 expect(r).toMatchObject({remaining:8800n,average:8800n,costs:2000n});
});

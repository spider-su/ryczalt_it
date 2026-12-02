import {describe,it,expect,vi} from "vitest";
vi.mock("expo-file-system/legacy",()=>({documentDirectory:"file:///test/"}));
vi.mock("react-native",()=>({Platform:{OS:"android"}}));
import {upcomingPayments} from "./upcomingPayments";
describe("upcoming payments",()=>{
 it("shows overdue and 30-day obligations, excludes paid amounts and retains correction differences",()=>{
  const estimate={missing:[],pitPayablePln:"100",vatPayablePln:"200",zusPayableMinor:"300"};
  const rows=upcomingPayments([{month:"2026-10",estimate,marks:{pit:"10000",vat:"15000",zus:"300"}},{month:"2026-11",estimate,marks:{pit:"10000"}}],"2026-12",new Date(2026,11,2));
  expect(rows.map(r=>[r.month,r.key,r.amountMinor,r.overdue])).toEqual([["2026-10","vat","5000",true],["2026-11","zus","300",false],["2026-11","vat","20000",false]]);
 });
 it("does not display unknown amounts as zero",()=>{
  expect(upcomingPayments([{month:"2026-11",estimate:{missing:["PIT"]},marks:{}}],"2026-12",new Date(2026,11,2)).every(r=>r.amountMinor===null)).toBe(true);
 });
});

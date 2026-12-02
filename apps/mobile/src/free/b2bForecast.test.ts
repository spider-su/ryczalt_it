import {describe,it,expect} from "vitest";
import {forecastB2b,parseForecastMoney} from "./b2bForecast";
import type {TaxSettings} from "./taxSettings";
const cfg:TaxSettings={effectiveFrom:"2026-01",ryczaltRate:"12",vatPayer:true,settlement:"monthly",priorYearRevenueMinor:"0",openingVatMinor:"0",paidZusSocialMinor:"0",paidZusHealthMinor:"0",jdgActive:true,qualifyingUop:true,voluntarySickness:false};
const input={rateMinor:18000n,period:"hourly" as const,workingDays:20,hoursPerDay:8,costMinor:300000n,months:12};
describe("isolated B2B scenario",()=>{
 it("uses the existing 12% tax engine and high-band default without subtracting VAT twice",()=>{
  expect(forecastB2b(input,cfg,"2026")).toMatchObject({revenue:2880000n,pit:336600n,zus:149504n,remaining:2093896n,periodTotal:25126752n,outputVat:662400n,band:"HIGH"});
 });
 it("supports equivalent day and month rates",()=>{
  const expected=forecastB2b(input,cfg,"2026");
  expect(forecastB2b({...input,period:"daily",rateMinor:144000n},cfg,"2026")).toEqual(expected);
  expect(forecastB2b({...input,period:"monthly",rateMinor:2880000n},cfg,"2026")).toEqual(expected);
 });
 it("rejects unverified years and malformed amounts",()=>{
  expect(forecastB2b(input,cfg,"2027")).toBeNull();
  expect(parseForecastMoney("180,50")).toBe(18050n);
  expect(parseForecastMoney("12.345")).toBeNull();
  expect(parseForecastMoney("-1")).toBeNull();
 });
});

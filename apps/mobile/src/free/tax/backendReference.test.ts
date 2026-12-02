import {describe,it,expect} from "vitest";
import {calculateRyczalt} from "./ryczalt";
import {calculateVat} from "./vat";
import {calculateZus} from "./zus";
/** Reference assertions ported from the Java calculator tests at main 4914683.
 * These exercise identical inputs; they do not prove full end-to-end ledger parity. */
describe("backend calculator reference scenarios",()=>{
 it("matches January Wfirma PIT from RyczaltCalculatorTest",()=>{
  const result=calculateRyczalt({revenueByRate:[{rateBasisPoints:1200,revenueMinor:6177123n}],socialContributionDeduction:0n,healthContributionPaid:138498n});
  expect(result).toMatchObject({healthDeductionMinor:69249n,taxableBasePln:61079n,calculatedTaxPln:7329n});
 });
 it("matches the backend VAT correction and carry-forward boundaries",()=>{
  const result=calculateVat({outputBeforeCorrections:10049n,salesCorrections:-50n,deductibleInput:1049n,adjustments:49n,carryForward:2050n});
  expect(result).toMatchObject({output:9999n,payable:69n});
  expect(calculateVat({outputBeforeCorrections:10049n,salesCorrections:0n,deductibleInput:8049n,adjustments:0n,carryForward:3050n})).toMatchObject({payable:0n,carryForward:11n});
 });
 it("matches the backend JDG and qualifying employment contribution cases",()=>{
  const input={jdgActive:true,qualifyingUop:false,zusRegime:"JDG" as const,voluntarySickness:false,ytdRyczaltRevenueMinor:6000001n,socialContributionPaidMinor:164982n,healthContributionPaidMinor:83058n};
  expect(calculateZus(input)).toMatchObject({socialMinor:178829n,healthMinor:83058n,totalMinor:261887n,deductibleSocialMinor:164982n,healthBand:"MEDIUM"});
  expect(calculateZus({...input,qualifyingUop:true,ytdRyczaltRevenueMinor:0n,socialContributionPaidMinor:0n,healthContributionPaidMinor:49835n})).toMatchObject({socialMinor:0n,healthMinor:49835n,totalMinor:49835n,healthBand:"LOW"});
 });
 it("keeps health payable separate from health actually paid",()=>{
  expect(calculateZus({jdgActive:true,qualifyingUop:true,zusRegime:"JDG",voluntarySickness:false,ytdRyczaltRevenueMinor:0n,explicitHealthBand:"HIGH",socialContributionPaidMinor:0n,healthContributionPaidMinor:138498n})).toMatchObject({healthMinor:149504n,healthPaidForDeductionMinor:138498n,totalMinor:149504n});
 });
});

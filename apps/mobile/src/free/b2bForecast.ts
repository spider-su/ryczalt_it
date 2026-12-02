import type {TaxSettings} from "./taxSettings";
import {calculateNativeMonth} from "./tax/monthly";
import {healthBand} from "./tax/zus";
export type RatePeriod="hourly"|"daily"|"monthly";
export type ForecastInput={rateMinor:bigint;period:RatePeriod;workingDays:number;hoursPerDay:number;costMinor:bigint;months:number};
export function parseForecastMoney(value:string):bigint|null{
 const match=/^(\d{1,10})(?:[,.](\d{1,2}))?$/.exec(value.trim());
 return match?BigInt(match[1]!)*100n+BigInt((match[2]??"").padEnd(2,"0")):null;
}
/** Standalone scenario, never an accounting fact. Costs are effective expenses after recoverable VAT.
 * No assumed VAT credit, no annual health reconciliation, no unverified future tax rules. */
export function forecastB2b(input:ForecastInput,settings:TaxSettings,year:string){
 if(year!=="2026"||settings.jdgActive===undefined||settings.qualifyingUop===undefined||settings.voluntarySickness===undefined)return null;
 if(input.rateMinor<0n||input.costMinor<0n||!Number.isInteger(input.workingDays)||input.workingDays<0||input.workingDays>31||
 !Number.isInteger(input.hoursPerDay)||input.hoursPerDay<1||input.hoursPerDay>24||!Number.isInteger(input.months)||input.months<1||input.months>12)return null;
 const multiplier=input.period==="hourly"?input.workingDays*input.hoursPerDay:input.period==="daily"?input.workingDays:1;
 const revenue=input.rateMinor*BigInt(multiplier);
 const prior=BigInt(settings.priorYearRevenueMinor||"0");
 const band=prior>0n?healthBand(prior):"HIGH";
 const outputVat=(revenue*23n+50n)/100n;
 const tax=calculateNativeMonth({revenueByRate:[{rateBasisPoints:1200,revenueMinor:revenue}],vat:{outputBeforeCorrections:outputVat,salesCorrections:0n,deductibleInput:0n,adjustments:0n,carryForward:0n},zus:{jdgActive:settings.jdgActive,qualifyingUop:settings.qualifyingUop,voluntarySickness:settings.voluntarySickness,zusRegime:"JDG",ytdRyczaltRevenueMinor:0n,explicitHealthBand:band}});
 const pit=tax.pitPayablePln*100n,zus=tax.zusPayableMinor;
 const remaining=revenue-input.costMinor-pit-zus;
 return {revenue,cost:input.costMinor,pit,zus,outputVat,remaining,periodTotal:remaining*BigInt(input.months),band};
}

import type { MonthlyInvoiceSummary } from "./monthlyInvoiceSummary";
import type { CompleteTaxEstimate } from "./completeTaxEstimate";
import { monthlyEarnings } from "./monthlyEarnings";
export type AnnualPeriod={summary:MonthlyInvoiceSummary;tax:CompleteTaxEstimate;covered:boolean};
export function annualEarnings(periods:readonly AnnualPeriod[]){
 const rows=periods.map(({summary,tax,covered})=>{
  const earnings=monthlyEarnings(summary,tax,covered);
  const net=covered&&summary.issuedNetPlnMinor!==null?BigInt(summary.issuedNetPlnMinor):null;
  return {month:summary.month,net,earnings,estimated:Boolean(tax.assumptions?.length||tax.provisional?.length)};
 });
 const complete=rows.filter(r=>r.earnings!==null&&r.net!==null);
 const revenue=rows.filter(r=>r.net!==null);
 const sum=(key:"remaining"|"totalTax"|"costs")=>complete.reduce((a,r)=>a+r.earnings![key],0n);
 const remaining=sum("remaining");
 return {completeRevenue:complete.reduce((a,r)=>a+r.net!,0n),rows,completeCount:complete.length,revenueCount:revenue.length,revenue:revenue.reduce((a,r)=>a+r.net!,0n),remaining,taxes:sum("totalTax"),costs:sum("costs"),average:complete.length?remaining/BigInt(complete.length):null};
}

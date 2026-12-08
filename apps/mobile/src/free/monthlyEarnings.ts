import type { MonthlyInvoiceSummary } from "./monthlyInvoiceSummary";
import type { CompleteTaxEstimate } from "./completeTaxEstimate";
/** Invoice-based amount before purchases, after estimated obligations; not a bank balance or actual payments.
 * Monthly VAT carry-forward can shift cash between periods. Do not count it as a refund. */
export function monthlyEarnings(summary:MonthlyInvoiceSummary,tax:CompleteTaxEstimate,covered:boolean) {
 if(!covered || tax.missing.length || summary.issuedGrossPlnMinor===null || summary.receivedGrossPlnMinor===null ||
    tax.pitPayablePln===undefined || tax.vatPayablePln===undefined || tax.zusPayableMinor===undefined)return null;
 const sales=BigInt(summary.issuedGrossPlnMinor),costs=BigInt(summary.receivedGrossPlnMinor);
 const pit=BigInt(tax.pitPayablePln)*100n,vat=BigInt(tax.vatPayablePln)*100n,zus=BigInt(tax.zusPayableMinor);
 const totalTax=pit+vat+zus;
 const remaining=sales-totalTax;
 return {sales,costs,pit,vat,zus,totalTax,remaining};
}

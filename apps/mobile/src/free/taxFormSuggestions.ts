import type { CompleteTaxEstimate } from "./completeTaxEstimate";
export type Suggestion = {label:string; minor:string};
export type SuggestionGroup = {title:string; rows:Suggestion[]};
export function taxFormSuggestions(value: CompleteTaxEstimate): SuggestionGroup[] {
 const f=value.formInputs;
 const row=(label:string,minor:string):Suggestion=>({label,minor});
 const whole=(pln:string)=> (BigInt(pln)*100n).toString();
 return [
  {title:"PIT — ryczałt 12%",rows:[
   ...(f?[row("Przychód",f.revenueMinor),row("Odliczenie składek społecznych",f.socialDeductionMinor),row("Odliczenie składki zdrowotnej",f.healthDeductionMinor),row("Podstawa opodatkowania",whole(f.taxableBasePln))]:[]),
   ...(value.pitPayablePln!==undefined?[row("Ryczałt do zapłaty",whole(value.pitPayablePln))]:[])]},
  {title:"VAT — JPK_V7M",rows:[
   ...(f?[row("VAT należny",f.outputVatMinor),row("VAT naliczony do odliczenia",f.inputVatMinor)]:[]),
   ...(value.vatCarryForwardPln!==undefined?[row("VAT do przeniesienia",whole(value.vatCarryForwardPln))]:[]),
   ...(value.vatPayablePln!==undefined?[row("VAT do zapłaty",whole(value.vatPayablePln))]:[])]},
  {title:"ZUS — DRA",rows:[
   ...(f?[row("Składki społeczne i fundusze",f.socialDueMinor),row("Składka zdrowotna",f.healthDueMinor)]:[]),
   ...(value.zusPayableMinor!==undefined?[row("Łącznie do zapłaty",value.zusPayableMinor)]:[])]},
 ].filter(group=>group.rows.length>0);
}
export function copyableAmount(minor:string):string {
 const value=BigInt(minor), absolute=value<0n?-value:value;
 return (value<0n?"-":"")+(absolute/100n).toString()+","+String(absolute%100n).padStart(2,"0");
}

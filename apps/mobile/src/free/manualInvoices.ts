import type { KsefInvoice } from "./invoiceLedger";
import { netPlnFromNbp, priorBusinessDay } from "./nbpInvoiceFx";
export type ManualInvoice = {source:"manual"; direction?:"issued"|"received"; market?:"PL"|"EU"; id:string; month:string; supplier:string; vatId:string; number:string; kind:"service"|"goods"; currency:"PLN"|"EUR"|"USD"; netMinor:string; taxDate:string; rateScaled:string; rateDate:string; rateSource?:"NBP"|"manual"|"PLN"; vatRate:23|8|5|0; deduction:100|50|0};
export function monthEnd(month:string):string {
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<"2026-01"||month>"2099-12") throw Error("Nieprawidłowy miesiąc");
 return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
}
export function parseManualAmount(value:string):string {
 const m=/^(\d+)(?:[,.](\d{1,2}))?$/.exec(value.trim());
 if(!m) throw Error("Wpisz poprawną kwotę netto");
 const n=BigInt(m[1]!)*100n+BigInt((m[2]??"").padEnd(2,"0"));
 if(n<=0n) throw Error("Kwota musi być dodatnia");
 return n.toString();
}
export const manualDirection=(i:ManualInvoice)=>i.direction??"received";
export const manualMarket=(i:ManualInvoice)=>i.market??"EU";
export function manualAmounts(i:ManualInvoice) {
 const net=BigInt(netPlnFromNbp(i.netMinor,i.rateScaled));
 const output=manualDirection(i)==="issued"&&manualMarket(i)==="EU"?0n:(net*BigInt(i.vatRate)+50n)/100n;
 return {net,output,input:manualDirection(i)==="issued"?0n:(output*BigInt(i.deduction)+50n)/100n};
}
export function validateManual(i:ManualInvoice):ManualInvoice {
 monthEnd(i.month);
 if(i.source!=="manual"||!/^manual-[a-z0-9-]+$/.test(i.id)||!i.supplier.trim()||!i.number.trim()||!i.vatId.trim()||!["service","goods"].includes(i.kind)||!["PLN","EUR","USD"].includes(i.currency)||!/^\d+$/.test(i.netMinor)||BigInt(i.netMinor)<=0n||!/^\d+$/.test(i.rateScaled)||BigInt(i.rateScaled)<=0n||i.taxDate.slice(0,7)!==i.month||!/^\d{4}-\d{2}-\d{2}$/.test(i.rateDate)||![23,8,5,0].includes(i.vatRate)||![100,50,0].includes(i.deduction))throw Error("Nieprawidłowa faktura spoza KSeF");
 if(!["issued","received"].includes(manualDirection(i))||!["PL","EU"].includes(manualMarket(i))|| (manualDirection(i)==="received"&&manualMarket(i)==="PL") || (manualDirection(i)==="issued"&&(i.deduction!==0||i.kind!=="service"||(manualMarket(i)==="EU"&&i.vatRate!==0))))throw Error("Nieobsługiwany rodzaj faktury");
 priorBusinessDay(i.rateDate);
 if(i.rateSource!==undefined&&!(["NBP","manual","PLN"] as string[]).includes(i.rateSource))throw Error("Nieprawidłowe źródło kursu");
 const prior=priorBusinessDay(i.taxDate);
 if(i.currency==="PLN"?i.rateScaled!=="10000":i.rateDate>prior)throw Error("Nieprawidłowy kurs walutowy");
 return i;
}
const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
export function potentialDuplicate(i:ManualInvoice, invoices:readonly KsefInvoice[]):boolean {
 return invoices.some(k=>k.direction===manualDirection(i)&&normalize(k.invoiceNumber??"")===normalize(i.number)&&
 (manualDirection(i)==="issued"||normalize(k.sellerName??"")===normalize(i.supplier)||normalize(k.sellerNip??"")===normalize(i.vatId.replace(/^PL/i,""))));
}
export function sameManual(a:ManualInvoice,b:ManualInvoice):boolean {
 return manualDirection(a)===manualDirection(b)&&normalize(a.vatId)===normalize(b.vatId)&&normalize(a.number)===normalize(b.number);
}

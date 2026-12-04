import * as FS from "expo-file-system/legacy";
import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";

type StorageCipher = { encryptInvoiceRecord(plaintext:string,context:string):Promise<string>;decryptInvoiceRecord(payload:string,context:string):Promise<string> };
function cipher():StorageCipher {
 const module=requireOptionalNativeModule<StorageCipher>("RyczaltKsefCrypto");
 if(Platform.OS!=="android"||!module)throw Error("Encrypted invoice review storage unavailable");
 return module;
}
function context(path:string):string {return path.slice(FS.documentDirectory!.length); }

export type InvoiceReview = {
 ksefId:string; direction:"issued"|"received"; accountingMonth:string;
 deductibleVatMinor?:string; // explicit override; absence uses the supplier VAT rule
 approvedThroughKsefId?:string; // last KSeF correction explicitly reviewed
 sourceAmounts?:true; // verified figures describe this source document, including signed correction deltas
 vatAccountingMonth?:string;
 bookedNetPlnMinor?:string; // verified PLN net or signed correction delta
 bookedVatPlnMinor?:string; // verified PLN VAT or signed correction delta
 nbpRateScaled?:string; // exact four-decimal NBP rate, 10000 = 1.0000
 nbpEffectiveDate?:string; // NBP table date
};
export type MonthInvoiceReviews = Record<string,InvoiceReview>;
const MONTH=/^\d{4}-(0[1-9]|1[0-2])$/;
const NIP=/^\d{10}$/;
const MONEY=/^-?\d+$/;
function file(nip:string,month:string):string {
 if(!NIP.test(nip)||!MONTH.test(month)||month<"2026-01")throw Error("Invalid invoice accounting period");
 if(Platform.OS==="web"||!FS.documentDirectory)throw Error("Native storage required");
 return FS.documentDirectory+"RyczaltIT/"+nip+"/"+month.slice(0,4)+"/"+month.slice(5)+"/invoice-review.json";
}
function validate(review:InvoiceReview):void {
 if (!review || typeof review !== "object" || Array.isArray(review)) throw Error("Invalid invoice accounting review");
 if(typeof review.ksefId!=="string"||typeof review.accountingMonth!=="string"||!/^[A-Za-z0-9-]{1,160}$/.test(review.ksefId)||!MONTH.test(review.accountingMonth)||
    review.accountingMonth<"2026-01"||!["issued","received"].includes(review.direction))
   throw Error("Invalid invoice accounting review");
 if(review.deductibleVatMinor!==undefined&&(typeof review.deductibleVatMinor!=="string"||!MONEY.test(review.deductibleVatMinor)))
   throw Error("Invalid deductible VAT override");
 if((review.bookedNetPlnMinor===undefined)!==(review.bookedVatPlnMinor===undefined))
   throw Error("Both PLN net and VAT are required");
 if(review.bookedNetPlnMinor!==undefined&&(typeof review.bookedNetPlnMinor!=="string"||typeof review.bookedVatPlnMinor!=="string"||!MONEY.test(review.bookedNetPlnMinor)||
     !MONEY.test(review.bookedVatPlnMinor??"")))
   throw Error("Invalid verified PLN amounts");
 if((review.nbpRateScaled === undefined) !== (review.nbpEffectiveDate === undefined))
   throw Error("Incomplete NBP provenance");
 if(review.nbpRateScaled !== undefined && (typeof review.nbpRateScaled!=="string"||typeof review.nbpEffectiveDate!=="string"||!/^\d+$/.test(review.nbpRateScaled) || BigInt(review.nbpRateScaled) <= 0n ||
    !/^\d{4}-\d{2}-\d{2}$/.test(review.nbpEffectiveDate??"")))
   throw Error("Invalid NBP provenance");
 if(review.approvedThroughKsefId!==undefined && !/^[A-Za-z0-9-]{1,160}$/.test(review.approvedThroughKsefId))
   throw Error("Invalid approved KSeF document");
 if(review.sourceAmounts!==undefined && review.sourceAmounts!==true)
   throw Error("Invalid invoice amount provenance");
 if(review.vatAccountingMonth!==undefined && (typeof review.vatAccountingMonth!=="string"||!MONTH.test(review.vatAccountingMonth) || review.vatAccountingMonth<"2026-01"))
   throw Error("Invalid VAT accounting period");
 if(review.direction==="issued"&&review.deductibleVatMinor!==undefined)
   throw Error("Sales invoice must not have deductible VAT");
}
export async function loadMonthInvoiceReviews(nip:string,month:string):Promise<MonthInvoiceReviews>{
 const path=file(nip,month);
 if(!(await FS.getInfoAsync(path)).exists)return {};
 const parsed:unknown=JSON.parse(await cipher().decryptInvoiceRecord(await FS.readAsStringAsync(path),context(path)));
 return parseInvoiceReviews(parsed);
}
export function parseInvoiceReviews(parsed:unknown):MonthInvoiceReviews{
 if(!parsed||Array.isArray(parsed)||typeof parsed!=="object")throw Error("Invalid invoice review data");
 const reviews=parsed as MonthInvoiceReviews;
 for(const [key,value] of Object.entries(reviews)){
   validate(value);
   if(value.ksefId!==key)throw Error("Invoice review ID mismatch");
 }
 return reviews;
}
export async function saveInvoiceReview(nip:string,issueMonth:string,review:InvoiceReview):Promise<void>{
 validate(review);
 const path=file(nip,issueMonth);
 const previous=await loadMonthInvoiceReviews(nip,issueMonth);
 const next={...previous,[review.ksefId]:review};
 const folder=path.slice(0,path.lastIndexOf("/")+1);
 await FS.makeDirectoryAsync(folder,{intermediates:true});
 const temp=path+".tmp";
 await FS.writeAsStringAsync(temp,await cipher().encryptInvoiceRecord(JSON.stringify(next),context(path)));
 const backup=path+".bak";
 const exists=(await FS.getInfoAsync(path)).exists;
 if(exists)await FS.moveAsync({from:path,to:backup});
 try{
   await FS.moveAsync({from:temp,to:path});
   if(exists)await FS.deleteAsync(backup,{idempotent:true});
 }catch(error){
   await FS.deleteAsync(temp,{idempotent:true});
   if(exists&&!(await FS.getInfoAsync(path)).exists)await FS.moveAsync({from:backup,to:path});
   throw error;
 }
}

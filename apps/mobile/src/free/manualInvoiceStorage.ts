import * as FS from "expo-file-system/legacy";
import { serializeCompanyWrite, companyRevision } from "./companyWrites";
import { loadCompany } from "./localCompany";
import { monthEnd, validateManual, sameManual, type ManualInvoice } from "./manualInvoices";
function root(nip:string){if(!FS.documentDirectory||!/^\d{10}$/.test(nip))throw Error("Invalid profile");return FS.documentDirectory+"RyczaltIT/"+nip+"/";}
function path(nip:string,month:string){monthEnd(month);return root(nip)+month.slice(0,4)+"/"+month.slice(5)+"/manual-invoices.json";}
async function readMonth(nip:string,month:string):Promise<ManualInvoice[]>{
 const p=path(nip,month);if(!(await FS.getInfoAsync(p)).exists)return [];
 const rows=JSON.parse(await FS.readAsStringAsync(p)) as ManualInvoice[];
 if(!Array.isArray(rows))throw Error("Invalid manual invoices");
 return rows.map(i=>{if(i.month!==month)throw Error("Invalid manual invoice month");return validateManual(i);});
}
export async function readManualInvoices(nip:string):Promise<ManualInvoice[]>{
 const rows=await Promise.all(Array.from({length:12},(_,i)=>readMonth(nip,"2026-"+String(i+1).padStart(2,"0"))));
 return rows.flat();
}
export function saveManualInvoice(nip:string, invoice:ManualInvoice, remove=false):Promise<ManualInvoice[]>{
 const revision=companyRevision();
 return serializeCompanyWrite(async()=>{
 if(companyRevision()!==revision||(await loadCompany())?.nip!==nip)throw Error("Zmieniono firmę");
 validateManual(invoice);
 const all=await readManualInvoices(nip);
 if(!remove&&all.some(i=>i.id!==invoice.id&&sameManual(i,invoice)))throw Error("Faktura już istnieje");
 const rows=all.filter(i=>i.month===invoice.month&&i.id!==invoice.id);
 if(!remove)rows.push(invoice);
 const p=path(nip,invoice.month);
 await FS.makeDirectoryAsync(p.slice(0,p.lastIndexOf("/")+1),{intermediates:true});
 await FS.writeAsStringAsync(p+".tmp",JSON.stringify(rows));
 await FS.moveAsync({from:p+".tmp",to:p});
 return all.filter(i=>i.month!==invoice.month).concat(rows);
 });
}

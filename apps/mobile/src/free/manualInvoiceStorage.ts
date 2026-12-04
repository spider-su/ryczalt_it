import * as FS from "expo-file-system/legacy";
import { serializeCompanyWrite, companyRevision } from "./companyWrites";
import { loadCompany } from "./localCompany";
import { monthEnd, validateManual, sameManual, type ManualInvoice } from "./manualInvoices";
function root(nip:string){if(!FS.documentDirectory||!/^\d{10}$/.test(nip))throw Error("Invalid profile");return FS.documentDirectory+"RyczaltIT/"+nip+"/";}
function path(nip:string,month:string){monthEnd(month);return root(nip)+month.slice(0,4)+"/"+month.slice(5)+"/manual-invoices.json";}
async function readMonth(nip:string,month:string):Promise<ManualInvoice[]>{
 const p=path(nip,month);
 if(!(await FS.getInfoAsync(p)).exists){
  if(!(await FS.getInfoAsync(p+".bak")).exists)return [];
  await FS.moveAsync({from:p+".bak",to:p});
 }
 const rows=JSON.parse(await FS.readAsStringAsync(p)) as ManualInvoice[];
 if(!Array.isArray(rows))throw Error("Invalid manual invoices");
 return rows.map(i=>{if(i.month!==month)throw Error("Invalid manual invoice month");return validateManual(i);});
}
export async function readManualInvoices(nip:string):Promise<ManualInvoice[]>{
 const base=root(nip);
 if(!(await FS.getInfoAsync(base)).exists)return [];
 const rows:ManualInvoice[]=[];
 for(const year of await FS.readDirectoryAsync(base)){
  if(!/^\d{4}$/.test(year)||year<"2026"||year>"2099")continue;
  for(const month of await FS.readDirectoryAsync(base+year+"/")){
   if(/^(0[1-9]|1[0-2])$/.test(month))rows.push(...await readMonth(nip,year+"-"+month));
  }
 }
 return rows;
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
 const exists=(await FS.getInfoAsync(p)).exists;
 if(exists){await FS.deleteAsync(p+".bak",{idempotent:true});await FS.moveAsync({from:p,to:p+".bak"});}
 try{await FS.moveAsync({from:p+".tmp",to:p});}
 catch(e){if(exists&&!(await FS.getInfoAsync(p)).exists)await FS.moveAsync({from:p+".bak",to:p});throw e;}
 await FS.deleteAsync(p+".bak",{idempotent:true});
 return all.filter(i=>i.month!==invoice.month).concat(rows);
 });
}

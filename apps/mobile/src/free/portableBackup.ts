import * as FS from "expo-file-system/legacy";
import {requireOptionalNativeModule} from "expo-modules-core";
import {serializeCompanyWrite,companyRevision} from "./companyWrites";
import {loadCompany} from "./localCompany";
import {readInvoiceLedger} from "./jsonInvoiceLedger";
import {mergeKsefInvoices,type KsefInvoice} from "./invoiceLedger";
import {validateManual,type ManualInvoice} from "./manualInvoices";
import {validateTaxSettings,type TaxSettings} from "./taxSettings";
import {portablePath,encryptedPath,parseBackup,type PortableBackup} from "./portableBackupFormat";
type Cipher={encryptInvoiceRecord(value:string,context:string):Promise<string>;decryptInvoiceRecord(value:string,context:string):Promise<string>};
function root(nip:string){if(!FS.documentDirectory||!/^\d{10}$/.test(nip))throw Error("Nieprawidłowy profil");return FS.documentDirectory+"RyczaltIT/"+nip+"/";}
function cipher(){const c=requireOptionalNativeModule<Cipher>("RyczaltKsefCrypto");if(!c)throw Error("Brak szyfrowania");return c;}
const exists=async(p:string)=>(await FS.getInfoAsync(p)).exists;
async function collect(base:string,dir:string,out:Record<string,string>){
 if(!await exists(base+dir))return;
 for(const name of await FS.readDirectoryAsync(base+dir)){
  const rel=dir+name;
  if(portablePath(rel)){
   const raw=await FS.readAsStringAsync(base+rel);
   const clear=encryptedPath(rel)||raw.startsWith("v1:")?await cipher().decryptInvoiceRecord(raw,(base+rel).slice(FS.documentDirectory!.length)):raw;
   JSON.parse(clear);out[rel]=clear;
  }else if(/^(?:settings|\d{4}(?:\/(?:0[1-9]|1[0-2])(?:\/invoices)?)?)$/.test(rel)){
   await collect(base,rel+"/",out);
  }
 }
}
export async function exportBackup(nip:string):Promise<string>{
 await readInvoiceLedger(nip);
 return serializeCompanyWrite(async()=>{
  if((await loadCompany())?.nip!==nip)throw Error("Zmieniono firmę");
  const files:Record<string,string>={};
  await collect(root(nip),"",files);
  const backup:PortableBackup={version:1,nip,createdAt:new Date().toISOString(),files};
  return JSON.stringify(backup);
 });
}
/** Restore is intentionally non-destructive: only absent files or identical
 * records are accepted. Conflicts are reported before any write. Sync markers
 * are excluded so imported invoices never falsely establish complete coverage. */
export async function restoreBackup(nip:string,raw:string):Promise<number>{
 const backup=parseBackup(raw,nip);
 const revision=companyRevision();
 return serializeCompanyWrite(async()=>{
  if(companyRevision()!==revision||(await loadCompany())?.nip!==nip)throw Error("Zmieniono firmę");
  const base=root(nip),pending: {path:string;value:string}[]=[];
  for(const [rel,value] of Object.entries(backup.files)){
   const parsed=JSON.parse(value);
   if(rel.includes("/invoices/")){
    const doc=parsed as KsefInvoice;
    mergeKsefInvoices({taxpayerNip:nip,invoices:[]},[doc]);
    if(rel!==doc.issueDate.slice(0,7).replace("-","/")+"/invoices/"+doc.ksefId+".json")throw Error("Niezgodna faktura");
   }else if(rel.startsWith("settings/")){
    validateTaxSettings(parsed as TaxSettings);
    if(rel!=="settings/"+parsed.effectiveFrom+".json")throw Error("Niezgodny okres");
   }else if(rel.endsWith("/manual-invoices.json")){
    if(!Array.isArray(parsed))throw Error("Nieprawidłowe faktury ręczne");
    for(const i of parsed as ManualInvoice[]){validateManual(i);if(rel!==i.month.replace("-","/")+"/manual-invoices.json")throw Error("Niezgodny miesiąc");}
   }
   const path=base+rel;
   if(await exists(path)){
    const stored=await FS.readAsStringAsync(path);
    const clear=encryptedPath(rel)||stored.startsWith("v1:")?await cipher().decryptInvoiceRecord(stored,path.slice(FS.documentDirectory!.length)):stored;
    if(JSON.stringify(JSON.parse(clear))!==JSON.stringify(parsed))throw Error("Konflikt kopii: "+rel+". Nie zmieniono danych.");
    continue;
   }
   if(await exists(path+".bak"))throw Error("Najpierw odzyskaj dane lokalne: "+rel);
   pending.push({path,value:encryptedPath(rel)?await cipher().encryptInvoiceRecord(value,path.slice(FS.documentDirectory!.length)):value});
  }
  const created:string[]=[];
  try{
   for(const {path,value} of pending){
    await FS.makeDirectoryAsync(path.slice(0,path.lastIndexOf("/")+1),{intermediates:true});
    await FS.writeAsStringAsync(path+".restore.tmp",value);
    if(await exists(path))throw Error("Dane zmieniły się podczas odtwarzania");
    await FS.moveAsync({from:path+".restore.tmp",to:path});created.push(path);
   }
  }catch(e){for(const path of created)await FS.deleteAsync(path,{idempotent:true});throw e;}
  return created.length;
 });
}

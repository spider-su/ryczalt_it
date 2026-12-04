import * as FS from "expo-file-system/legacy";
import {requireOptionalNativeModule} from "expo-modules-core";
import {serializeCompanyWrite,companyRevision} from "./companyWrites";
import {loadCompany} from "./localCompany";
import {readInvoiceLedger} from "./jsonInvoiceLedger";
import {mergeKsefInvoices,type KsefInvoice} from "./invoiceLedger";
import {validateManual,type ManualInvoice} from "./manualInvoices";
import {validateTaxSettings,type TaxSettings} from "./taxSettings";
import {portablePath,encryptedPath,parseBackup,type PortableBackup} from "./portableBackupFormat";
import {validateMonthlyTaxFacts} from "./monthlyTaxFacts";
import {parseMonthPaymentMark,parseObligationMarks} from "./monthlyPaymentStatus";
import {parseInvoiceReviews} from "./monthlyInvoiceReview";
import {validateSupplierVatRules} from "./supplierVatStorage";
import {validateCorrectionLinks} from "./correctionLinks";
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
function validateRecord(path: string, value: unknown, nip: string): void {
 if (!value || typeof value !== "object") throw Error("Nieprawidłowe dane kopii");
 if (path === "supplier-vat-rules.json") {
  validateSupplierVatRules(value);
  return;
 }
 if (path === "correction-links.json") {
  validateCorrectionLinks(value);
  return;
 }
 if (path.startsWith("settings/")) {
  const settings = value as TaxSettings;
  if ([settings.priorYearRevenueMinor, settings.openingVatMinor, settings.paidZusSocialMinor, settings.paidZusHealthMinor]
   .some(amount => typeof amount !== "string")) throw Error("Nieprawidłowa kwota ustawień");
  validateTaxSettings(settings);
  if (path !== "settings/" + settings.effectiveFrom + ".json") throw Error("Niezgodny okres");
  return;
 }
 const [year, monthNumber, filename] = path.split("/");
 const month = `${year}-${monthNumber}`;
 if (month < "2026-01") throw Error("Nieobsługiwany okres kopii");
 switch (filename) {
  case "invoices": {
   const doc = value as KsefInvoice;
   for (const field of ["netMinor", "vatMinor", "grossMinor"] as const) {
    if (typeof doc[field] !== "string") throw Error("Nieprawidłowa kwota faktury KSeF");
   }
   for (const field of ["vatPlnMinor", "invoiceNumber", "saleDate", "sellerName", "serviceDescription"] as const) {
    if (doc[field] !== undefined && typeof doc[field] !== "string") throw Error("Nieprawidłowe dane faktury KSeF");
   }
   mergeKsefInvoices({ taxpayerNip: nip, invoices: [] }, [doc]);
   if (path !== doc.issueDate.slice(0, 7).replace("-", "/") + "/invoices/" + doc.ksefId + ".json")
    throw Error("Niezgodna faktura");
   return;
  }
  case "manual-invoices.json": {
   if (!Array.isArray(value)) throw Error("Nieprawidłowe faktury ręczne");
   const ids = new Set<string>();
   for (const invoice of value as ManualInvoice[]) {
    if (!invoice || typeof invoice.netMinor !== "string" || typeof invoice.rateScaled !== "string")
     throw Error("Nieprawidłowa kwota faktury ręcznej");
    validateManual(invoice);
    if (invoice.month !== month || ids.has(invoice.id)) throw Error("Niezgodna faktura ręczna");
    ids.add(invoice.id);
   }
   return;
  }
  case "taxes.json": validateMonthlyTaxFacts(value, month); return;
  case "payment-status.json": parseMonthPaymentMark(value); return;
  case "obligation-payments.json": parseObligationMarks(value); return;
  case "invoice-review.json": parseInvoiceReviews(value); return;
  default: throw Error("Nieobsługiwany plik kopii");
 }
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
   validateRecord(rel, parsed, nip);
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
  const created: string[] = [];
  const staged: {path:string; temp:string}[] = [];
  try {
   // Stage every new file before publishing any of them to the accounting directories.
   for (const {path,value} of pending) {
    await FS.makeDirectoryAsync(path.slice(0,path.lastIndexOf("/")+1), {intermediates:true});
    const temp = path + ".restore.tmp";
    staged.push({path,temp});
    await FS.writeAsStringAsync(temp,value);
   }
   for (const {path,temp} of staged) {
    if (await exists(path)) throw Error("Dane zmieniły się podczas odtwarzania");
    await FS.moveAsync({from:temp,to:path});
    created.push(path);
   }
  } catch (error) {
   const cleanup = await Promise.allSettled([...created, ...staged.map(item => item.temp)]
    .map(path => FS.deleteAsync(path,{idempotent:true})));
   if (cleanup.some(result => result.status === "rejected"))
    throw new Error("Nie udało się całkowicie cofnąć odtwarzania. Sprawdź dane przed ponowną próbą.", {cause: error});
   throw error;
  }
  return created.length;
 });
}

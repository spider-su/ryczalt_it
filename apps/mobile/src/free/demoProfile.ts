import type { LocalCompany } from "./localCompany";
import type { KsefInvoice, InvoiceLedger } from "./invoiceLedger";
import type { TaxSettings } from "./taxSettings";
import type { ManualInvoice } from "./manualInvoices";
import { monthEnd } from "./manualInvoices";

// Deliberately invalid checksum; never submit this internal storage key to a registry.
export const DEMO_NIP = "0000000001";
export const isDemo = (nip: string | undefined) => nip === DEMO_NIP;
export function demoCompany(): LocalCompany {
  return { nip: DEMO_NIP, name: "DEMO — Firma przykładowa", regon: null, statusVat: "Czynny",
    residenceAddress: null, workingAddress: null, retrievedAt: new Date().toISOString(), requestId: null };
}
export const demoSettings: TaxSettings = { effectiveFrom: "2026-01", ryczaltRate: "12", vatPayer: true,
  settlement: "monthly", priorYearRevenueMinor: "32000000", openingVatMinor: "0",
  paidZusSocialMinor: "0", paidZusHealthMinor: "0", jdgActive: true, qualifyingUop: false, voluntarySickness: false };
export function demoFixtures(latest: string): { ledger: InvoiceLedger; manual: ManualInvoice[] } {
  const invoices: KsefInvoice[] = [], manual: ManualInvoice[] = [];
  const synchronizedMonths: Record<string,string> = {};
  for (let m=1; m<=12; m++) {
    const month = "2026-" + String(m).padStart(2,"0");
    if (month > latest) break;
    const date = month+"-15", id = "DEMO-"+month;
    const base: KsefInvoice = { ksefId:id+"-sale", invoiceNumber:id+"/S", taxpayerNip:DEMO_NIP,
      direction:"issued", kind:"standard", issueDate:date, saleDate:date, currency:"PLN",
      netMinor:"2000000", vatMinor:"460000", grossMinor:"2460000", buyerName:"Klient demonstracyjny",
      buyerIdentityChecked:true, classification:"taxable", source:"ksef" };
    invoices.push(base, {...base,ksefId:id+"-purchase",invoiceNumber:id+"/P",direction:"received",
      netMinor:"100000",vatMinor:"23000",grossMinor:"123000",buyerName:undefined,buyerIdentityChecked:undefined,
      sellerName:"Dostawca demonstracyjny",sellerNip:"0000000002"});
    if(m===1) invoices.push({...base,ksefId:id+"-correction",invoiceNumber:id+"/K",kind:"correction",
      correctionOf:base.ksefId,correctionAmountMode:"delta",correctionTiming:"2",netMinor:"-10000",vatMinor:"-2300",grossMinor:"-12300"});
    manual.push({source:"manual",direction:"issued",market:"EU",id:"manual-demo-"+month,month,
      supplier:"Demo EU",vatId:"DEMO-EU",number:id+"/EU",kind:"service",currency:"PLN",netMinor:"500000",
      taxDate:monthEnd(month),rateScaled:"10000",rateDate:monthEnd(month),rateSource:"PLN",vatRate:0,deduction:0});
    synchronizedMonths[month]=date+"T12:00:00.000Z";
  }
  return {ledger:{taxpayerNip:DEMO_NIP,invoices,synchronizedMonths},manual};
}

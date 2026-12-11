import * as FS from "expo-file-system/legacy";
import { changeCompany } from "./companyWrites";
import { loadCompany, saveCompany } from "./localCompany";
import { deleteInvoiceLedger, persistInvoiceLedger } from "./jsonInvoiceLedger";
import { saveTaxSettings } from "./taxSettings";
import { saveMonthlyTaxFacts } from "./monthlyTaxFacts";
import { validateManual } from "./manualInvoices";
import { DEMO_NIP, demoCompany, demoFixtures, demoSettings } from "./demoProfile";

export function startDemo(latest: string) {
  return changeCompany(async () => {
    if (await loadCompany()) throw Error("Usuń aktywny profil przed uruchomieniem demo.");
    if (!FS.documentDirectory) throw Error("Brak pamięci lokalnej.");
    const {ledger,manual}=demoFixtures(latest);
    await deleteInvoiceLedger(DEMO_NIP);
    await saveTaxSettings(DEMO_NIP,demoSettings);
    await persistInvoiceLedger(ledger);
    for(const row of manual) {
      validateManual(row);
      const dir=FS.documentDirectory+"RyczaltIT/"+DEMO_NIP+"/"+row.month.slice(0,4)+"/"+row.month.slice(5)+"/";
      await FS.makeDirectoryAsync(dir,{intermediates:true});
      await FS.writeAsStringAsync(dir+"manual-invoices.json",JSON.stringify([row]));
      await saveMonthlyTaxFacts(DEMO_NIP,{month:row.month,openingVatMinor:"0",paidZusSocialMinor:"0",paidZusHealthMinor:"0"});
    }
    const company=demoCompany();
    await saveCompany(company);
    return company;
  });
}

import { freeColors as c } from "./freePalette";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { readInvoiceLedger } from "./jsonInvoiceLedger";
import { loadSupplierVatRules, saveSupplierVatRule } from "./supplierVatStorage";
import type { PurchaseVatCategory, SupplierVatRules } from "./purchaseVatRules";

export function SupplierVatRulesEditor({ nip, onlySupplier }: { nip: string; onlySupplier?: string }) {
  const [suppliers, setSuppliers] = useState<Record<string, string>>({});
  const [rules, setRules] = useState<SupplierVatRules>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([readInvoiceLedger(nip), loadSupplierVatRules(nip)])
      .then(([ledger, existing]) => {
        if (!live) return;
        const vendors: Record<string, string> = {};
        for (const invoice of ledger.invoices) {
          if (invoice.direction === "received" && invoice.sellerNip) {
            vendors[invoice.sellerNip] = invoice.sellerName || invoice.sellerNip;
          }
        }
        for (const rule of Object.values(existing))
          vendors[rule.supplierNip] ||= rule.supplierName;
        setSuppliers(vendors);
        setRules(existing);
      })
      .catch(reason => { if (live) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { live = false; };
  }, [nip]);
  async function save(supplierNip: string, category: PurchaseVatCategory) {
    setBusy(supplierNip); setError(null);
    try {
      const updated = await saveSupplierVatRule(nip, {
        supplierNip, supplierName: suppliers[supplierNip] || supplierNip, category,
      });
      setRules(updated);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Nie można zapisać dostawcy"); }
    finally { setBusy(null); }
  }
  return <View style={{gap:10,marginTop:16}}>
    <Text style={{fontWeight:"700",fontSize:17}}>Dostawcy zakupów — odliczenie VAT</Text>
    <Text>Na podstawie VAT z faktury KSeF: 50% paliwo i wydatki samochodowe, 100% pozostałe wydatki związane z działalnością. Wyjątki można ustawić przy fakturze.</Text>
    <Text>Zapisana klasyfikacja dostawcy będzie używana dla kolejnych faktur. Treść pozycji samochodowych na fakturze ma pierwszeństwo.</Text>
    {Object.keys(suppliers).length === 0 ? <Text>Brak rozpoznanych dostawców. Synchronizuj faktury KSeF, aby odczytać NIP sprzedawców.</Text> : null}
    {Object.entries(suppliers).filter(([id]) => !onlySupplier || id === onlySupplier).sort((a,b)=>a[1].localeCompare(b[1])).map(([supplierNip,name]) => <View key={supplierNip} style={{padding:10,borderWidth:1,borderColor:c.border,borderRadius:8,gap:6}}>
      <Text style={{fontWeight:"600"}}>{name}</Text>
      <Text>NIP: {supplierNip} • {rules[supplierNip]?.category === "vehicle" ? "50% VAT" : "100% VAT (domyślnie)"}</Text>
      <View style={{flexDirection:"row",gap:8}}>
        {([["general","100% inne"],["vehicle","50% pojazd/paliwo"]] as const).map(([category,label])=><Pressable key={category}
          accessibilityRole="button" disabled={busy !== null} onPress={() => void save(supplierNip, category)}
          style={{padding:9,backgroundColor:rules[supplierNip]?.category===category?c.accentSoft:c.border,borderRadius:8,flex:1}}>
          <Text>{label}</Text>
        </Pressable>)}
      </View>
    </View>)}
    {error ? <Text accessibilityRole="alert" style={{color:c.danger}}>{error}</Text> : null}
  </View>;
}

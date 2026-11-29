import { freeColors as c } from "./freePalette";
import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { KsefInvoice } from "./invoiceLedger";
import type { EffectiveInvoice } from "./effectiveInvoices";
import { saveInvoiceReview, type InvoiceReview } from "./monthlyInvoiceReview";
import { deductiblePurchaseVat, vatCategory, type SupplierVatRules } from "./purchaseVatRules";

function pln(minor: bigint): string {
  return `${minor / 100n},${(minor % 100n).toString().padStart(2, "0")} PLN`;
}
export function InvoiceReviewEditor({ nip, invoice, review, supplierRules, onSaved }: {
  nip: string; invoice: KsefInvoice | EffectiveInvoice; review?: InvoiceReview;
  supplierRules: SupplierVatRules; onSaved: () => void;
}) {
  const [accountingMonth, setAccountingMonth] = useState(review?.accountingMonth ?? invoice.issueDate.slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setAccountingMonth(review?.accountingMonth ?? invoice.issueDate.slice(0, 7));
  }, [review?.accountingMonth, invoice.issueDate]);
  const latestId = "lastDocumentKsefId" in invoice ? invoice.lastDocumentKsefId : invoice.ksefId;
  const needsCorrectionReview = latestId !== invoice.ksefId &&
    review?.approvedThroughKsefId !== latestId;
  const supported = invoice.kind === "standard" && invoice.currency === "PLN";
  const automatic = supported && invoice.direction === "received"
    ? deductiblePurchaseVat(invoice, supplierRules) : null;
  const deductible = supported && invoice.direction === "received"
    ? deductiblePurchaseVat(invoice, supplierRules, review?.deductibleVatMinor) : null;
  const category = invoice.direction === "received" ? vatCategory(invoice, supplierRules) : null;
  async function save(override?: bigint) {
    setBusy(true); setError(null);
    try {
      if (!supported) throw Error("Faktura wymaga osobnego rozliczenia");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(accountingMonth) || accountingMonth < "2026-01")
        throw Error("Nieprawidłowy miesiąc księgowania");
      await saveInvoiceReview(nip, invoice.issueDate.slice(0,7), {
        ksefId: invoice.ksefId,
        direction: invoice.direction,
        accountingMonth,
        approvedThroughKsefId: latestId,
        ...(invoice.direction === "received" ? {
          deductibleVatMinor: (override ?? deductible ?? 0n).toString(),
        } : {}),
      });
      onSaved();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Nie można zapisać korekty"); }
    finally { setBusy(false); }
  }
  return <View style={{gap:6,paddingTop:6}}>
    {invoice.direction === "received" ? <>
      {invoice.sellerName ? <Text>Sprzedawca: {invoice.sellerName}{invoice.sellerNip ? ` • NIP ${invoice.sellerNip}` : ""}</Text> : null}
      {invoice.serviceDescription ? <Text numberOfLines={2}>Pozycje: {invoice.serviceDescription}</Text> : null}
      <Text style={{fontWeight:"600",color:c.success}}>
        VAT do odliczenia: {deductible === null ? "wymaga odrębnego rozliczenia" : pln(deductible)}
      </Text>
      {automatic !== null ? <Text>Automatycznie: {category === "vehicle" ? "50% paliwo/pojazd" : "100% pozostałe"} z VAT faktury ({pln(BigInt(invoice.vatMinor))}). {review?.deductibleVatMinor !== undefined ? "Obowiązuje zapisany wyjątek dla tej faktury." : ""}</Text> : null}
      <Text>Wyjątek dla tej faktury, jeżeli VAT nie podlega standardowemu odliczeniu:</Text>
      <View style={{flexDirection:"row",gap:6}}>
        {([["100%",100n],["50%",50n],["0%",0n]] as const).map(([label,percentage])=>
          <Pressable key={label} accessibilityRole="button" disabled={busy || !supported}
            onPress={() => void save((BigInt(invoice.vatMinor)*percentage+50n)/100n)}
            style={{padding:9,backgroundColor:c.border,borderRadius:8,flex:1}}>
            <Text>{label}</Text>
          </Pressable>)}
      </View>
    </> : <Text>Przychód i VAT sprzedaży pobierane automatycznie z faktury KSeF (ryczałt 12%).</Text>}
    {review?.accountingMonth !== undefined || accountingMonth !== invoice.issueDate.slice(0, 7) ? <>
      <Text>Miesiąc księgowania (RRRR-MM)</Text>
      <TextInput accessibilityLabel="Miesiąc księgowania" value={accountingMonth}
        onChangeText={setAccountingMonth} style={{borderWidth:1,borderColor:c.border,padding:8,borderRadius:8}}/>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void save()} style={{padding:9,backgroundColor:c.accentSoft,borderRadius:8}}>
        <Text>Zapisz miesiąc księgowania</Text>
      </Pressable>
    </> : null}
    {needsCorrectionReview ? <Pressable accessibilityRole="button" disabled={busy || !supported}
      onPress={() => void save()} style={{padding:10,backgroundColor:c.accentSoft,borderRadius:8}}>
      <Text style={{fontWeight:"700"}}>Zatwierdź najnowszą korektę KSeF ({latestId})</Text>
    </Pressable> : null}
    {error ? <Text accessibilityRole="alert" style={{color:c.danger}}>{error}</Text> : null}
  </View>;
}

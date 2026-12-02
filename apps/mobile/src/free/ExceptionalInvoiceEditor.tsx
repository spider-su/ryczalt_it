import { formatEditableMinorUnits, formatMinorUnitsSummary } from "../utils/money";
import { freeColors as c } from "./freePalette";
import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { KsefInvoice } from "./invoiceLedger";
import type { EffectiveInvoice } from "./effectiveInvoices";
import { saveInvoiceReview, type InvoiceReview } from "./monthlyInvoiceReview";
import { resolveInvoicePln } from "./invoicePlnAmounts";
import { fetchNbpRate, netPlnFromNbp, type NbpVerifiedRate } from "./nbpInvoiceFx";
import type { SupplierVatRules } from "./purchaseVatRules";

function toMinor(value: string): string {
  const match = /^(-?)(\d+)(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!match) throw Error("Wprowadź zweryfikowaną kwotę PLN, również 0");
  const amount = BigInt(match[2]!) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
  return (match[1] === "-" ? -amount : amount).toString();
}
function toDisplay(minor?: string): string {
  return minor === undefined ? "" : formatEditableMinorUnits(minor);
}
export function ExceptionalInvoiceEditor({ nip, invoice, review, rules, onSaved }: {
  nip: string; invoice: KsefInvoice | EffectiveInvoice; review?: InvoiceReview;
  rules: SupplierVatRules; onSaved: () => void;
}) {
  const [net, setNet] = useState(toDisplay(review?.bookedNetPlnMinor));
  const sourceVat = invoice.kind === "correction" ? invoice.vatPlnMinor : undefined;
  const [vat, setVat] = useState(toDisplay(sourceVat ?? review?.bookedVatPlnMinor ?? invoice.vatPlnMinor));
  const [accountingMonth, setAccountingMonth] = useState(review?.accountingMonth ?? invoice.issueDate.slice(0,7));
  const [vatMonth, setVatMonth] = useState(review?.vatAccountingMonth ?? "");
  const isCorrection = invoice.kind === "correction";
  const periodOnly = isCorrection && invoice.currency === "PLN";
  const [saving, setSaving] = useState(false);
  const [nbpRate, setNbpRate] = useState<NbpVerifiedRate | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setNbpRate(null);
    setNet(toDisplay(review?.bookedNetPlnMinor));
    setVat(toDisplay(sourceVat ?? review?.bookedVatPlnMinor ?? invoice.vatPlnMinor));
    setAccountingMonth(review?.accountingMonth ?? invoice.issueDate.slice(0,7));
    setVatMonth(review?.vatAccountingMonth ?? "");
  }, [invoice.ksefId, invoice.kind, invoice.issueDate, invoice.vatPlnMinor,
      review?.bookedNetPlnMinor, review?.bookedVatPlnMinor, review?.accountingMonth, review?.vatAccountingMonth, sourceVat]);
  const ready = resolveInvoicePln(invoice, review, rules) !== null;
  async function fetchRate() {
    setSaving(true); setError(null);
    try {
      const quote = await fetchNbpRate(invoice.currency, invoice.saleDate ?? invoice.issueDate);
      setNbpRate(quote);
      setNet(toDisplay(netPlnFromNbp(invoice.netMinor, quote.rateScaled)));
      setVat(toDisplay(invoice.vatPlnMinor ?? "0"));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Nie można pobrać NBP"); }
    finally { setSaving(false); }
  }
  async function save() {
    setSaving(true); setError(null);
    try {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(accountingMonth) || accountingMonth < "2026-01")
        throw Error("Nieprawidłowy miesiąc księgowania");
      if (vatMonth && (!/^\d{4}-(0[1-9]|1[0-2])$/.test(vatMonth) || vatMonth < "2026-01"))
        throw Error("Nieprawidłowy miesiąc VAT");
      if (periodOnly) {
        await saveInvoiceReview(nip, invoice.issueDate.slice(0, 7), {
          ksefId: invoice.ksefId, direction: invoice.direction, accountingMonth,
          ...(vatMonth ? { vatAccountingMonth: vatMonth } : {}),
        });
        onSaved();
        return;
      }
      const bookedNetPlnMinor = toMinor(net);
      const bookedVatPlnMinor = toMinor(vat);
      const bookedVat = BigInt(bookedVatPlnMinor);
      const override = review?.deductibleVatMinor;
      // Preserve a previously confirmed override only if it still fits the new VAT amount.
      const keepOverride = override !== undefined &&
        (bookedVat >= 0n ? BigInt(override) >= 0n && BigInt(override) <= bookedVat
          : BigInt(override) <= 0n && BigInt(override) >= bookedVat);
      await saveInvoiceReview(nip, invoice.issueDate.slice(0, 7), {
        ksefId: invoice.ksefId, direction: invoice.direction, accountingMonth,
        sourceAmounts: true,
        ...(vatMonth ? { vatAccountingMonth: vatMonth } : {}),
        bookedNetPlnMinor, bookedVatPlnMinor,
        ...(nbpRate && bookedNetPlnMinor === netPlnFromNbp(invoice.netMinor, nbpRate.rateScaled) ?
          { nbpRateScaled: nbpRate.rateScaled, nbpEffectiveDate: nbpRate.effectiveDate } :
          review?.nbpRateScaled && review.nbpEffectiveDate &&
          bookedNetPlnMinor === review.bookedNetPlnMinor &&
          bookedVatPlnMinor === review.bookedVatPlnMinor ?
          { nbpRateScaled: review.nbpRateScaled, nbpEffectiveDate: review.nbpEffectiveDate } : {}),
        ...(invoice.direction === "received" && keepOverride ? { deductibleVatMinor: override } : {}),
      });
      onSaved();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Nie można zapisać rozliczenia"); }
    finally { setSaving(false); }
  }
  return <View style={{gap:7,paddingTop:6}}>
    <Text style={{fontWeight:"700",color:ready?c.success:"#b45309"}}>
      {periodOnly ? "Okres rozliczenia korekty" : ready ? "Zweryfikowane kwoty PLN" : invoice.kind === "standard" ?
        "Waluta obca — potrzebny potwierdzony przelicznik PLN" :
        "Korekta — potrzebne kwoty ZMIANY (różnicy) w PLN"}
    </Text>
    {invoice.saleDate ? <Text>Data sprzedaży: {invoice.saleDate}. Data wystawienia: {invoice.issueDate}.</Text> : null}
    {!periodOnly ? <Text>{invoice.kind === "standard" ?
      "Wprowadź kwotę netto w PLN według właściwego kursu podatkowego. VAT w PLN z KSeF jest podpowiedzią; zweryfikuj go." :
      "Wprowadź różnicę netto i VAT względem faktury korygowanej, a nie nowe wartości całej faktury. Dopuszczalne są kwoty ujemne."}</Text> : null}
    {!isCorrection || invoice.direction === "issued" ? <>
    <Text>{isCorrection ? "Miesiąc PIT (RRRR-MM)" : "Miesiąc rozliczenia (RRRR-MM)"}</Text>
    <TextInput accessibilityLabel="Miesiąc rozliczenia korekty" value={accountingMonth} onChangeText={setAccountingMonth}
      style={{borderWidth:1,borderColor:c.border,padding:9,borderRadius:8}}/>
    </> : null}
    {isCorrection ? <TextInput accessibilityLabel="Miesiąc VAT korekty" placeholder="Miesiąc VAT, jeśli inny niż ustalony z KSeF"
      value={vatMonth} onChangeText={setVatMonth} style={{borderWidth:1,borderColor:c.border,padding:9,borderRadius:8}} /> : null}
    {invoice.kind === "standard" && invoice.currency !== "PLN" ? <>
      <Pressable accessibilityRole="button" disabled={saving} onPress={() => void fetchRate()}
        style={{backgroundColor:c.accentSoft,padding:10,borderRadius:8}}><Text>Pobierz kurs NBP i przelicz netto PLN</Text></Pressable>
      {nbpRate ? <Text>NBP tabela A z {nbpRate.effectiveDate}: {(Number(nbpRate.rateScaled)/10000).toFixed(4)} PLN/{nbpRate.currency}. Zweryfikuj datę podatkową.</Text> : null}
    </> : null}
    {!periodOnly ? <>
    <Text>Netto PLN {invoice.kind === "standard" ? "(po przeliczeniu)" : "(zmiana)"}</Text>
    <TextInput accessibilityLabel="Netto w PLN" keyboardType="numbers-and-punctuation" value={net}
      onChangeText={setNet} style={{borderWidth:1,borderColor:c.border,padding:9,borderRadius:8}}/>
    <Text>VAT PLN {sourceVat !== undefined ? "(z KSeF)" : invoice.kind === "standard" ? "(po przeliczeniu)" : "(zmiana)"}</Text>
    <TextInput accessibilityLabel="VAT w PLN" keyboardType="numbers-and-punctuation" value={sourceVat === undefined ? vat : formatMinorUnitsSummary(sourceVat, "PLN")} editable={sourceVat === undefined}
      onChangeText={setVat} style={{borderWidth:1,borderColor:c.border,padding:9,borderRadius:8}}/>
    </> : null}
    <Pressable accessibilityRole="button" disabled={saving} onPress={() => void save()}
      style={{backgroundColor:c.accentSoft,padding:10,borderRadius:8}}>
      <Text style={{fontWeight:"700",color:c.accent}}>{saving?"Zapisywanie…":periodOnly?"Zapisz okresy":"Zapisz zweryfikowane kwoty PLN"}</Text>
    </Pressable>
    {error ? <Text accessibilityRole="alert" style={{color:c.danger}}>{error}</Text> : null}
  </View>;
}

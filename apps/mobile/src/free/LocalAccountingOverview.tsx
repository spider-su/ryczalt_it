import { useEffect, useState } from "react";
import { readInvoiceLedger } from "./jsonInvoiceLedger";
import { synchronizeKsefHistory } from "./synchronizeKsefHistory";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { InvoiceLedger } from "./invoiceLedger";
import { summarizeKsefMonth } from "./monthlyInvoiceSummary";
import { projectEffectiveInvoices } from "./effectiveInvoices";
import { loadCorrectionLinks } from "./correctionLinks";
import { loadTaxSettings, type TaxSettings } from "./taxSettings";
import { estimateCompleteTaxes, monthsSince2026, type CompleteTaxEstimate } from "./completeTaxEstimate";
import { loadMonthlyTaxFacts, type MonthlyTaxFacts } from "./monthlyTaxFacts";
import { loadMonthInvoiceReviews, type InvoiceReview } from "./monthlyInvoiceReview";
import { InvoiceReviewEditor } from "./InvoiceReviewEditor";
import { ExceptionalInvoiceEditor } from "./ExceptionalInvoiceEditor";
import { loadSupplierVatRules } from "./supplierVatStorage";
import type { SupplierVatRules } from "./purchaseVatRules";

export function monthOffset(month: string, delta: number): string {
  const [year, number] = month.split("-").map(Number);
  if (!year || !number || number < 1 || number > 12) throw new Error("Invalid month");
  const date = new Date(Date.UTC(year, number - 1 + delta, 1));
  const next = date.toISOString().slice(0, 7);
  return next < "2026-01" ? "2026-01" : next;
}
export function LocalAccountingOverview({ nip, mode }: { nip: string; mode: "invoices" | "taxes" }) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [ledger, setLedger] = useState<InvoiceLedger>({ taxpayerNip: nip, invoices: [] });
  const [taxSettings, setTaxSettings] = useState<TaxSettings[]>([]);
  const [factsHistory, setFactsHistory] = useState<Record<string, MonthlyTaxFacts | null>>({});
  const [invoiceReviews, setInvoiceReviews] = useState<Record<string, InvoiceReview>>({});
  const [correctionLinks, setCorrectionLinks] = useState<Record<string, string>>({});
  const [supplierVatRules, setSupplierVatRules] = useState<SupplierVatRules>({});
  const [factsMonth, setFactsMonth] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<string | null>(null);
  const [direction, setDirection] = useState<"all" | "issued" | "received">("all");
  const [loadedNip, setLoadedNip] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoadedNip(null);
    setLedger({ taxpayerNip: nip, invoices: [] });
    setCorrectionLinks({});
    setLoadError(null);
    void Promise.all([readInvoiceLedger(nip), loadTaxSettings(nip), loadCorrectionLinks(nip), loadSupplierVatRules(nip)])
      .then(([saved, settings, links, suppliers]) => { if (active) {
        setLedger(saved); setTaxSettings(settings); setCorrectionLinks(links);
        setSupplierVatRules(suppliers); setLoadedNip(nip);
      } })
      .catch(() => { if (active) setLoadError("Nie można odczytać zapisanych faktur."); });
    return () => { active = false; };
  }, [nip]);
  useEffect(() => {
    let live = true;
    setFactsHistory({});
    setInvoiceReviews({});
    setFactsMonth(null);
    const months = month >= "2026-01" ? monthsSince2026(month) : [];
    void Promise.all(months.map(async m => ({ month: m, facts: await loadMonthlyTaxFacts(nip, m), reviews: await loadMonthInvoiceReviews(nip, m) })))
      .then(rows => { if (live) { setFactsHistory(Object.fromEntries(rows.map(row => [row.month, row.facts]))); setInvoiceReviews(Object.assign({}, ...rows.map(row => row.reviews))); setFactsMonth(month); } })
      .catch(() => { if (live) setLoadError("Nie można odczytać danych podatkowych miesiąca."); });
    return () => { live = false; };
  }, [nip, month]);
  async function refreshReviews() {
    const months = month >= "2026-01" ? monthsSince2026(month) : [];
    const entries = await Promise.all(months.map(async m => loadMonthInvoiceReviews(nip, m)));
    setInvoiceReviews(Object.assign({}, ...entries));
  }
  async function sync() {
    if (syncing) return;
    setSyncing(true);
    setSyncError(null);
    try { await synchronizeKsefHistory(nip, (current, total, target) => setSyncProgress(`Synchronizacja ${current}/${total}: ${target}`)); const [saved, links] = await Promise.all([readInvoiceLedger(nip), loadCorrectionLinks(nip)]); setLedger(saved); setCorrectionLinks(links); }
    catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      try { setLedger(await readInvoiceLedger(nip)); setSyncError(`Nie ukończono synchronizacji: ${message}. Zapisane faktury pozostają dostępne.`); }
      catch { setLoadedNip(null); setLoadError("Nie można odczytać zapisanych faktur."); }
    }
    finally { setSyncProgress(null); setSyncing(false); }
  }
  const projection = projectEffectiveInvoices(ledger.invoices, correctionLinks);
  const summary = summarizeKsefMonth(ledger, month, correctionLinks);
  const formatSync = (value: string) => new Date(value).toLocaleString("pl-PL", { dateStyle: "medium", timeStyle: "short" });
  const estimate: CompleteTaxEstimate = month >= "2026-01" && factsMonth === month
    ? estimateCompleteTaxes(ledger, taxSettings, month, factsHistory, invoiceReviews, supplierVatRules, correctionLinks)
    : { missing: ["Wczytywanie danych księgowych miesiąca"] };
  const monthly = projection.invoices.filter((invoice) => invoice.issueDate.startsWith(month));
  const visible = monthly.filter((invoice) => direction === "all" || invoice.direction === direction);
  const money = (minor: string, currency: string) => {
    const amount = BigInt(minor); const absolute = amount < 0n ? -amount : amount;
    return `${amount < 0n ? "-" : ""}${(absolute / 100n).toString()},${(absolute % 100n).toString().padStart(2, "0")} ${currency}`;
  };
  return <View style={styles.container}>
    <View style={styles.monthRow}>
      <Pressable accessibilityRole="button" accessibilityLabel="Poprzedni miesiąc" disabled={month <= "2026-01"}
       accessibilityState={{ disabled: month <= "2026-01" }}
       onPress={() => setMonth((m) => monthOffset(m, -1))}
       style={[styles.nav, month <= "2026-01" && styles.disabledNav]}><Text>‹</Text></Pressable>
      <Text style={styles.title}>{month}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Następny miesiąc" onPress={() => setMonth((m) => monthOffset(m, 1))} style={styles.nav}><Text>›</Text></Pressable>
    </View>
    {loadError ? <Text accessibilityRole="alert" style={styles.muted}>{loadError}</Text> : null}
    {syncError ? <Text accessibilityRole="alert" style={styles.muted}>{syncError}</Text> : null}
    {loadedNip === nip && !loadError ? (mode === "invoices" ? <>
      <Text style={styles.title}>Faktury z KSeF</Text>
      <Pressable accessibilityRole="button" disabled={syncing} onPress={() => void sync()} style={styles.nav}><Text>{syncing ? "Synchronizacja…" : "Synchronizuj wszystkie faktury"}</Text></Pressable>
      {syncProgress ? <Text style={styles.muted}>{syncProgress}</Text> : null}
      <View style={styles.metrics}><View style={styles.metric}><Text style={styles.muted}>Sprzedaż</Text><Text style={styles.title}>{summary.issuedCount}</Text></View><View style={styles.metric}><Text style={styles.muted}>Zakupy</Text><Text style={styles.title}>{summary.receivedCount}</Text></View></View>
      <View style={styles.filters}>{([["all", "Wszystkie"], ["issued", "Sprzedaż"], ["received", "Zakupy"]] as const).map(([value, label]) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: direction === value }} onPress={() => setDirection(value)} style={[styles.filter, direction === value && styles.activeFilter]}><Text style={direction === value ? styles.activeText : styles.muted}>{label}</Text></Pressable>)}</View>
      <Text style={styles.muted}>{ledger.synchronizedMonths?.[month] ? `Ostatnia synchronizacja tego miesiąca: ${formatSync(ledger.synchronizedMonths[month])}` : "Synchronizacja nie została wykonana. Brak lokalnych faktur nie oznacza braku faktur w KSeF."}</Text>
      {projection.unresolved.map(issue => <Text accessibilityRole="alert" key={issue.ksefId} style={styles.muted}>• Korekta {issue.ksefId}: {issue.reason}. Wymaga weryfikacji przed obliczeniem podatków.</Text>)}
      {visible.length === 0 ? <Text style={styles.muted}>Brak zapisanych faktur dla wybranego miesiąca i filtra.</Text> : visible.map((invoice) => <View key={invoice.ksefId} style={styles.invoiceRow}><View style={styles.row}><Text style={styles.title}>{invoice.direction === "issued" ? "Sprzedaż" : "Zakup"}</Text><Text style={styles.amount}>{money(invoice.grossMinor, invoice.currency)}</Text></View><Text style={styles.muted}>{invoice.issueDate} • {invoice.correctionCount ? `Po ${invoice.correctionCount} korektach` : "Faktura"}</Text><Text style={styles.muted} numberOfLines={1}>KSeF: {invoice.lastDocumentKsefId}</Text>
        {invoice.correctionCount ? <Text style={styles.muted}>Wartości końcowe: pierwotna i {invoice.correctionCount} korekt • ostatnia {invoice.lastCorrectionDate}</Text> : null}<Text style={styles.muted}>Netto: {money(invoice.netMinor, invoice.currency)} • VAT: {money(invoice.vatMinor, invoice.currency)}</Text>
        {invoice.currency !== "PLN" || invoice.kind !== "standard" ?
         <ExceptionalInvoiceEditor nip={nip} invoice={invoice}
           review={invoiceReviews[invoice.ksefId]} rules={supplierVatRules}
           onSaved={() => void refreshReviews()} /> :
         <InvoiceReviewEditor nip={nip} invoice={invoice}
           review={invoiceReviews[invoice.ksefId]} supplierRules={supplierVatRules}
           onSaved={() => void refreshReviews()} />}
      </View>)}
    </> : <>
      <Text style={styles.title}>Gotowość rozliczenia</Text>
      <View style={styles.metrics}>{(["PIT", "VAT", "ZUS"] as const).map((label) => <View key={label} style={styles.metric}><Text style={styles.muted}>{label}</Text><Text style={styles.title}>{label === "PIT" && "pitPayablePln" in estimate && estimate.pitPayablePln !== undefined ? `${estimate.pitPayablePln} PLN` : label === "VAT" && "vatPayablePln" in estimate && estimate.vatPayablePln !== undefined ? `${estimate.vatPayablePln} PLN` : label === "ZUS" && "zusPayableMinor" in estimate && estimate.zusPayableMinor !== undefined ? `${(BigInt(estimate.zusPayableMinor)/100n).toString()},${(BigInt(estimate.zusPayableMinor)%100n).toString().padStart(2,"0")} PLN` : "—"}</Text><Text style={styles.muted}>{estimate.missing.length === 0 ? "Szacunek" : "Wymaga danych"}</Text></View>)}</View>
      <Text style={styles.muted}>Podsumowanie KSeF: {summary.issuedCount} sprzedaży, {summary.receivedCount} zakupów.</Text>
      {estimate.vatCarryForwardPln !== undefined ? <Text style={styles.muted}>VAT do przeniesienia: {estimate.vatCarryForwardPln} PLN</Text> : null}
      <Text style={styles.muted}>Szacunki PIT, VAT i ZUS na podstawie danych KSeF i ustawień. Weryfikuj daty podatkowe, odliczenia oraz faktycznie zapłacone składki.</Text>
      {estimate.assumptions?.length ? <Text style={styles.muted}>Poprzednie miesiące: składki uznano za opłacone i oszacowano według standardowego ZUS. Są to założenia, nie potwierdzenia wpłat.</Text> : null}
      {estimate.missing.map((reason) => <Text key={reason} style={styles.muted}>• {reason}</Text>)}
      <Text style={styles.muted}>Podsumowanie faktur jest informacyjne, nie stanowi deklaracji podatkowej.</Text>
    </>) : !loadError ? <Text style={styles.muted}>Wczytywanie faktur…</Text> : null}
  </View>;
}
const styles = StyleSheet.create({
  container: { gap: 12, paddingVertical: 14 },
  monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  nav: { paddingHorizontal: 20, paddingVertical: 10, backgroundColor: "#e2e8f0", borderRadius: 10 },
  disabledNav: { opacity: 0.35 },
  title: { fontWeight: "700", fontSize: 17, color: "#132a48" },
  muted: { color: "#64748b", lineHeight: 21 },
  metrics: { flexDirection: "row", gap: 8 },
  metric: { flex: 1, backgroundColor: "#f1f5f9", borderRadius: 12, padding: 12, gap: 5 },
  filters: { flexDirection: "row", gap: 8 },
  filter: { flex: 1, alignItems: "center", padding: 9, borderRadius: 10, backgroundColor: "#f1f5f9" },
  activeFilter: { backgroundColor: "#dbeafe" },
  activeText: { color: "#1565c0", fontWeight: "700" },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  amount: { fontWeight: "700", color: "#1565c0", fontSize: 16 },
  invoiceRow: { borderBottomWidth: 1, borderBottomColor: "#e2e8f0", paddingVertical: 10, gap: 4 },
});

import { ExceptionalInvoiceEditor } from "./ExceptionalInvoiceEditor";
import { loadSupplierVatRules } from "./supplierVatStorage";
import type { SupplierVatRules } from "./purchaseVatRules";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { readInvoiceLedger } from "./jsonInvoiceLedger";
import { readIncompleteKsefInvoices, type IncompleteKsefInvoice } from "./incompleteKsefInvoices";
import { synchronizeKsefHistory } from "./synchronizeKsefHistory";
import { findKsefRateLimit, restoreKsefCooldown } from "./ksefRateLimit";
import { readKsefSyncState, writeKsefSyncState, type KsefSyncState } from "./ksefSyncState";
import {
  AppState,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { needsBuyerIdentity, type InvoiceLedger } from "./invoiceLedger";
import { B2bForecastPanel } from "./B2bForecastPanel";
import { AnnualEarningsChart } from "./AnnualEarningsChart";
import { annualEarnings } from "./annualEarnings";
import { monthlyEarnings } from "./monthlyEarnings";
import { summarizeKsefMonth } from "./monthlyInvoiceSummary";
import { hasCorrectionAmounts, projectEffectiveInvoices, invoiceDisplayMonth } from "./effectiveInvoices";
import { loadCorrectionLinks } from "./correctionLinks";
import {
  loadTaxSettings,
  settingsForMonth,
  type TaxSettings,
} from "./taxSettings";
import {
  estimateCompleteTaxes,
  monthsSince2026,
  type CompleteTaxEstimate,
} from "./completeTaxEstimate";
import { loadMonthlyTaxFacts, type MonthlyTaxFacts } from "./monthlyTaxFacts";
import {
  loadMonthInvoiceReviews,
  type InvoiceReview,
} from "./monthlyInvoiceReview";
import { InvoiceReviewEditor } from "./InvoiceReviewEditor";
import { MonthPaymentStatus } from "./MonthPaymentStatus";
import { MonthlyTaxFactsEditor } from "./MonthlyTaxFactsEditor";
import { loadKsefCredentialMetadata } from "./ksefCredentials";
import { useNetworkState } from "expo-network";
import { sourceReview } from "./ksefTaxEntries";
import { resolveInvoicePln } from "./invoicePlnAmounts";
import { loadObligationMarks, type ObligationMarks, type MonthLiability } from "./monthlyPaymentStatus";
import { upcomingPayments } from "./upcomingPayments";
import { freeColors as c } from "./freePalette";
import { freeUi as ui } from "./freeUi";
import { FreeListRow } from "./FreeListRow";
import { LocalCounterparties } from "./LocalCounterparties";
import { taxFormSuggestions, copyableAmount } from "./taxFormSuggestions";
import { formatMinorUnitsSummary as money } from "../utils/money";
import { invoiceCounterparty } from "./counterpartyDirectory";

export function monthOffset(month: string, delta: number): string {
  const [year, number] = month.split("-").map(Number);
  if (!year || !number || number < 1 || number > 12)
    throw new Error("Invalid month");
  const date = new Date(Date.UTC(year, number - 1 + delta, 1));
  const next = date.toISOString().slice(0, 7);
  return next < "2026-01" ? "2026-01" : next;
}
type AccountingMode = "home" | "invoices" | "taxes";
export type WorkspaceMode = AccountingMode | "counterparties";
type Props = {
  nip: string;
  mode: WorkspaceMode;
  active: boolean;
  startSync: boolean;
  onSyncStarted: () => void;
  month: string;
  latestMonth: string;
  onMonthChange: (month: string) => void;
  settingsRevision: number;
  onNavigate: (screen: WorkspaceMode) => void;
  onSettings: (
    section: "tax" | "ksef" | "suppliers",
    supplierNip?: string,
  ) => void;
};
export function LocalAccountingOverview({
  nip,
  mode,
  active,
  startSync,
  onSyncStarted,
  month,
  latestMonth,
  onMonthChange,
  settingsRevision,
  onNavigate,
  onSettings,
}: Props) {
  const { isInternetReachable, isConnected } = useNetworkState();
  const offline = isInternetReachable === false || isConnected === false;
  const [credential, setCredential] = useState<
    "loading" | "saved" | "missing" | "error"
  >("loading");
  const [supplierVatRules, setSupplierVatRules] = useState<SupplierVatRules>(
    {},
  );
  const [settingsError, setSettingsError] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [partyFocus, setPartyFocus] =
    useState<ReturnType<typeof invoiceCounterparty>>(null);
  const [showFacts, setShowFacts] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [factsRevision, setFactsRevision] = useState(0);
  const [annualView,setAnnualView]=useState(false);
  const [showForecast,setShowForecast]=useState(false);
  useEffect(()=>{if(mode!=="home")setShowForecast(false);},[mode]);
  useEffect(()=>{if(!active||mode!=="home"||!showForecast)return;const subscription=BackHandler.addEventListener("hardwareBackPress",()=>{setShowForecast(false);return true;});return()=>subscription.remove();},[active,mode,showForecast]);
  const [paymentRevision,setPaymentRevision]=useState(0);
  const [paymentHistory,setPaymentHistory]=useState<Record<string,ObligationMarks>|null>(null);
  useEffect(()=>{
    let live=true;
    setPaymentHistory(null);
    const periods=monthsSince2026(latestMonth);
    void Promise.all(periods.map(async m=>[m,await loadObligationMarks(nip,m)] as const))
      .then(rows=>{if(live)setPaymentHistory(Object.fromEntries(rows));})
      .catch(()=>{if(live)setPaymentHistory(null);});
    return()=>{live=false;};
  },[nip,latestMonth,paymentRevision,settingsRevision]);
  const scroll = useRef<ScrollView>(null);
  const offsets = useRef<Record<AccountingMode, number>>({
    home: 0,
    invoices: 0,
    taxes: 0,
  });

  useEffect(() => {
    let live = true;
    void loadKsefCredentialMetadata(nip)
      .then((value) => {
        if (live) setCredential(value ? "saved" : "missing");
      })
      .catch(() => {
        if (live) setCredential("error");
      });
    setSettingsLoaded(false);
    setSettingsError(false);
    void Promise.all([loadTaxSettings(nip), loadSupplierVatRules(nip)])
      .then(([settings, rules]) => {
        if (live) {
          setTaxSettings(settings);
          setSupplierVatRules(rules);
        }
      })
      .catch(() => {
        if (live) setSettingsError(true);
      })
      .finally(() => {
        if (live) setSettingsLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [nip, settingsRevision]);

  useEffect(() => {
    if (!active || mode !== "invoices" || expanded === null) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        setExpanded(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [active, mode, expanded]);

  const [ledger, setLedger] = useState<InvoiceLedger>({
    taxpayerNip: nip,
    invoices: [],
  });
  const [taxSettings, setTaxSettings] = useState<TaxSettings[]>([]);
  const [factsHistory, setFactsHistory] = useState<
    Record<string, MonthlyTaxFacts | null>
  >({});
  const [invoiceReviews, setInvoiceReviews] = useState<
    Record<string, InvoiceReview>
  >({});
  const [correctionLinks, setCorrectionLinks] = useState<
    Record<string, string>
  >({});
  const [factsMonth, setFactsMonth] = useState<string | null>(null);
  const [factsError, setFactsError] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const syncInProgress = useRef(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<KsefSyncState | null>(null);
  const [clock, setClock] = useState(Date.now);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const remaining = Math.max(0, Math.ceil(((syncState?.retryAt ?? 0) - clock) / 1000));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => { setForeground(state === "active"); setClock(Date.now()); });
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => { subscription.remove(); clearInterval(timer); };
  }, []);
  useEffect(() => {
    let live = true;
    void readKsefSyncState(nip).then(state => {
      if (!live) return;
      if (state.retryAt) restoreKsefCooldown(state.retryAt);
      setSyncState(state);
    }).catch(() => { if (live) { setSyncState({}); setSyncError("Nie można odczytać stanu synchronizacji."); } });
    return () => { live = false; };
  }, [nip]);
  const [incomplete, setIncomplete] = useState<IncompleteKsefInvoice[]>([]);
  const [expandedIncomplete, setExpandedIncomplete] = useState<string | null>(null);
  const [copiedIncomplete, setCopiedIncomplete] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<string | null>(null);
  const [direction, setDirection] = useState<"all" | "issued" | "received">(
    "all",
  );
  const [loadedNip, setLoadedNip] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoadedNip(null);
    setLedger({ taxpayerNip: nip, invoices: [] });
    setCorrectionLinks({});
    setIncomplete([]);
    setLoadError(null);
    void Promise.all([readInvoiceLedger(nip), loadCorrectionLinks(nip)])
      .then(([saved, links]) => {
        if (active) {
          setLedger(saved);
          setCorrectionLinks(links);
          setLoadedNip(nip);
        }
      })
      .catch(() => {
        if (active) setLoadError("Nie można odczytać zapisanych faktur.");
      });
    return () => {
      active = false;
    };
  }, [nip]);
  useEffect(() => {
    let live = true;
    setFactsHistory({});
    setInvoiceReviews({});
    setFactsMonth(null);
    setFactsError(false);
    const months = latestMonth >= "2026-01" ? monthsSince2026(latestMonth) : [];
    void Promise.all(
      months.map(async (m) => ({
        month: m,
        facts: await loadMonthlyTaxFacts(nip, m),
        reviews: await loadMonthInvoiceReviews(nip, m),
      })),
    )
      .then((rows) => {
        if (live) {
          setFactsHistory(
            Object.fromEntries(rows.map((row) => [row.month, row.facts])),
          );
          setInvoiceReviews(
            Object.assign({}, ...rows.map((row) => row.reviews)),
          );
          setFactsMonth(month);
        }
      })
      .catch(() => {
        if (live) setFactsError(true);
      });
    return () => {
      live = false;
    };
  }, [nip, month, latestMonth, factsRevision]);
  useEffect(() => {
    let live = true;
    void readIncompleteKsefInvoices(nip, month)
      .then(rows => { if (live) setIncomplete(rows); })
      .catch(() => { if (live) setIncomplete([]); });
    return () => { live = false; };
  }, [nip, month]);

  async function sync() {
    if (syncInProgress.current || !syncState || (syncState.retryAt ?? 0) > Date.now()) return;
    syncInProgress.current = true;
    setSyncing(true);
    setSyncError(null);
    try {
      await synchronizeKsefHistory(nip, (current, total, target) =>
        setSyncProgress(`Synchronizacja ${current}/${total}: ${target}`),
        undefined,
        target => setSyncProgress(`Import historii w tle: oczekiwanie na ${target} (1 min).`),
        async () => { const [saved,links]=await Promise.all([readInvoiceLedger(nip),loadCorrectionLinks(nip)]);setLedger(saved);setCorrectionLinks(links); },
      );
      const completed = { completedAt: new Date().toISOString() };
      await writeKsefSyncState(nip, completed);
      setSyncState(completed);
      const [saved, links] = await Promise.all([
        readInvoiceLedger(nip),
        loadCorrectionLinks(nip),
      ]);
      setLedger(saved);
      setCorrectionLinks(links);
      setIncomplete(await readIncompleteKsefInvoices(nip, month));
    } catch (reason) {
      const limit = findKsefRateLimit(reason);
      const nextState: KsefSyncState = { ...(syncState.completedAt ? {completedAt:syncState.completedAt} : {}), ...(limit ? {retryAt:limit.retryAt} : {}) };
      setSyncState(nextState);
      let stateWriteFailed = false;
      try { await writeKsefSyncState(nip, nextState); } catch { stateWriteFailed = true; }
      const message = (reason instanceof Error ? reason.message : String(reason)) + (stateWriteFailed ? ". Nie zapisano stanu synchronizacji" : "");
      try {
        const [saved, links] = await Promise.all([
          readInvoiceLedger(nip),
          loadCorrectionLinks(nip),
        ]);
        setLedger(saved);
        setCorrectionLinks(links);
        setIncomplete(await readIncompleteKsefInvoices(nip, month));
        setSyncError(
          `Nie ukończono synchronizacji: ${message}. Zapisane faktury pozostają dostępne.`,
        );
      } catch {
        setLoadedNip(null);
        setLoadError("Nie można odczytać zapisanych faktur.");
      }
    } finally {
      syncInProgress.current = false;
      setSyncProgress(null);
      setSyncing(false);
    }
  }
  const resumeSync = useEffectEvent(() => { void sync(); });
  useEffect(() => {
    if (syncState?.retryAt && remaining === 0 && !syncing && foreground && active && !offline && credential === "saved" && loadedNip === nip && !loadError) resumeSync();
  }, [syncState, remaining, syncing, foreground, active, offline, credential, loadedNip, nip, loadError]);
  const startWizardSync = useEffectEvent(() => {
    onSyncStarted();
    if (credential === "saved" && !offline && !loadError) void sync();
  });
  useEffect(() => {
    if (
      startSync &&
      syncState !== null &&
      active &&
      credential !== "loading" &&
      (loadedNip === nip || loadError)
    )
      startWizardSync();
  }, [startSync, active, credential, loadedNip, loadError, nip, syncState]);

  const projection = useMemo(
    () => projectEffectiveInvoices(ledger.invoices.filter(invoice => invoice.issueDate >= "2026-01-01"), correctionLinks),
    [ledger.invoices, correctionLinks],
  );
  const missingBuyerIdentity = useMemo(
    () => ledger.invoices.some(needsBuyerIdentity),
    [ledger.invoices],
  );
  const summary = summarizeKsefMonth(ledger, month, correctionLinks);
  const documents = useMemo(() => new Map(ledger.invoices.map(invoice => [invoice.ksefId, invoice])), [ledger.invoices]);
  const formatSync = (value: string) =>
    new Date(value).toLocaleString("pl-PL", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  const calculate = (source: InvoiceLedger) => estimateCompleteTaxes(
    source, taxSettings, month, factsHistory, invoiceReviews, supplierVatRules, correctionLinks,
  );
  const estimate: CompleteTaxEstimate = factsMonth === month && settingsLoaded && !settingsError
      ? calculate(ledger) : {
          missing: [
            factsError
              ? "Nie można odczytać danych podatkowych miesiąca."
              : "Wczytywanie danych księgowych miesiąca",
          ],
        };
  function paymentLiability(value: CompleteTaxEstimate): MonthLiability | undefined {
    if (value.missing.length || value.provisional?.length || value.pitPayablePln === undefined ||
        value.vatPayablePln === undefined || value.zusPayableMinor === undefined) return undefined;
    return { pit: (BigInt(value.pitPayablePln) * 100n).toString(),
      vat: (BigInt(value.vatPayablePln) * 100n).toString(), zus: value.zusPayableMinor };
  }
  const liability = paymentLiability(estimate);
  const annual=useMemo(()=>{
    if(mode!=="home"||!annualView||factsMonth!==month||!settingsLoaded||settingsError)return null;
    return annualEarnings(monthsSince2026(latestMonth).filter(m=>m.slice(0,4)===month.slice(0,4)).map(m=>({
      summary:summarizeKsefMonth(ledger,m,correctionLinks),covered:Boolean(ledger.synchronizedMonths?.[m]),
      tax:estimateCompleteTaxes(ledger,taxSettings,m,factsHistory,invoiceReviews,supplierVatRules,correctionLinks)
    })));
  },[mode,annualView,factsMonth,month,settingsLoaded,settingsError,latestMonth,ledger,taxSettings,factsHistory,invoiceReviews,supplierVatRules,correctionLinks]);
  const nextPayments=useMemo(()=>{
    if(mode!=="home"||!paymentHistory||factsMonth!==month||!settingsLoaded||settingsError)return null;
    const periods=monthsSince2026(latestMonth).map(m=>({month:m,marks:paymentHistory[m]??{},
      estimate:estimateCompleteTaxes(ledger,taxSettings,m,factsHistory,invoiceReviews,supplierVatRules,correctionLinks)}));
    return upcomingPayments(periods,latestMonth,new Date());
  },[mode,paymentHistory,factsMonth,month,settingsLoaded,settingsError,latestMonth,ledger,taxSettings,factsHistory,invoiceReviews,supplierVatRules,correctionLinks]);
  const beforeCorrections = liability && projection.invoices.some(invoice => invoice.correctionCount > 0) &&
    (mode === "home" || mode === "taxes")
    ? paymentLiability(calculate({ ...ledger, invoices: ledger.invoices.filter(invoice => invoice.kind !== "correction") }))
    : undefined;
  const monthly = projection.invoices.filter((invoice) =>
    invoiceDisplayMonth(invoice) === month,
  );
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const query = invoiceSearch.trim().toLocaleLowerCase("pl");
  const visible = monthly.filter(invoice => {
    if (direction !== "all" && invoice.direction !== direction) return false;
    const party = invoiceCounterparty(invoice);
    return !query || [invoice.invoiceNumber,invoice.ksefId,invoice.issueDate,invoice.saleDate,party?.name,party?.nip,
      money(invoice.grossMinor,invoice.currency)].some(value=>value?.toLocaleLowerCase("pl").includes(query));
  });
  const syncedAt = ledger.synchronizedMonths?.[month];
  const earnings = monthlyEarnings(summary,estimate,Boolean(syncedAt));
  const hasSourceInvoices = monthly.length > 0 || ledger.invoices.some((invoice) =>
    invoice.issueDate.startsWith(month),
  );
  const syncLabel = syncing
    ? "Synchronizacja KSeF"
    : remaining > 0
      ? "Synchronizacja wstrzymana — limit KSeF"
      : offline
      ? "Tryb offline"
      : syncError
        ? "Nie ukończono importu"
        : syncedAt && !hasSourceInvoices
          ? "Brak faktur w KSeF"
          : syncedAt
            ? "Miesiąc zsynchronizowany"
            : hasSourceInvoices
              ? "Niepełny import"
              : "Miesiąc przed synchronizacją";
  const syncDetail =
    syncProgress ??
    (remaining > 0
      ? `Wznowienie za ${Math.floor(remaining / 60)} min ${remaining % 60} s. Połączenie zostanie wznowione w aktywnej aplikacji.`
      : syncState?.completedAt
      ? `Ostatnia pełna synchronizacja: ${formatSync(syncState.completedAt)}`
      : syncedAt
      ? `Ostatni zakończony import miesiąca: ${formatSync(syncedAt)}`
      : monthly.length
        ? "Zapisane faktury są dostępne."
        : "Brak potwierdzonego wyniku importu.");
  const values = [
    [
      "Ryczałt",
      estimate.pitPayablePln === undefined
        ? undefined
        : money((BigInt(estimate.pitPayablePln) * 100n).toString(), "zł"),
    ],
    [
      "VAT",
      estimate.vatPayablePln === undefined
        ? undefined
        : money((BigInt(estimate.vatPayablePln) * 100n).toString(), "zł"),
    ],
    [
      "ZUS",
      estimate.zusPayableMinor === undefined
        ? undefined
        : money(estimate.zusPayableMinor, "zł"),
    ],
  ] as const;
  const total =
    estimate.pitPayablePln !== undefined &&
    estimate.vatPayablePln !== undefined &&
    estimate.zusPayableMinor !== undefined
      ? money(
          (
            (BigInt(estimate.pitPayablePln) + BigInt(estimate.vatPayablePln)) *
              100n +
            BigInt(estimate.zusPayableMinor)
          ).toString(),
          "zł",
        )
      : "—";
  const taxRows = (
    <View style={styles.heroCard}>
      <Text style={styles.muted}>Podatki i składki razem</Text>
      <Text style={styles.total}>{total}</Text>
      <View style={styles.detailDivider}/>
      {values.map(([label, value]) => (
        <View key={label} style={styles.taxRow}>
          <View style={styles.rowText}>
            <Text style={styles.title}>{label}</Text>
            <Text style={styles.muted}>
              {value === undefined ? "Wymaga danych" : estimate.provisional?.length || (label === "ZUS" && estimate.independentZus) || (label === "VAT" && estimate.vatOnly) ? "Wstępny szacunek" : "Szacunek"}
            </Text>
          </View>
          <Text
            style={styles.amount}
            accessibilityLabel={value ?? "Brak wyliczenia"}
          >
            {value ?? "—"}
          </Text>
        </View>
      ))}
    </View>
  );
  function changeMonth(delta: number) {
    const next = monthOffset(month, delta);
    if (next < "2026-01" || next > latestMonth) return;
    for (const key of ["home", "invoices", "taxes"] as const)
      offsets.current[key] = 0;
    setExpanded(null);
    setShowFacts(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
    onMonthChange(next);
  }
  const syncAction =
    credential === "saved" ? (
      <Button
        primary
        label={
          syncing
            ? "Synchronizacja…"
            : remaining > 0
              ? "Oczekiwanie na KSeF…"
            : syncError
              ? "Ponów synchronizację"
              : "Synchronizuj z KSeF"
        }
        disabled={syncing || offline || !syncState || remaining > 0}
        onPress={() => void sync()}
      />
    ) : (
      <Button
        primary
        label="Skonfiguruj dostęp do KSeF"
        disabled={credential === "loading"}
        onPress={() => onSettings("ksef")}
      />
    );
  const monthLabel = new Date(`${month}-01T12:00:00Z`).toLocaleDateString(
    "pl-PL",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );
  if(mode==="home"&&showForecast)return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Button label="‹ Pulpit" onPress={()=>setShowForecast(false)}/>
    <View style={styles.card}><B2bForecastPanel key={month} year={month.slice(0,4)} settings={settingsLoaded&&!settingsError?settingsForMonth(taxSettings,month):null}/></View>
  </ScrollView>;
  return (
    <View style={styles.container}>
      {loadedNip === nip && !loadError ? (
        <View
          style={[styles.container, mode !== "counterparties" && styles.hidden]}
        >
          <LocalCounterparties
            invoices={projection.invoices}
            missingBuyerIdentity={missingBuyerIdentity}
            focus={partyFocus}
            active={active && mode === "counterparties"}
            onInvoices={() => onNavigate("invoices")}
            onSupplierRules={(id) => onSettings("suppliers", id)}
          />
        </View>
      ) : null}
      {mode === "counterparties" ? (
        loadedNip !== nip || loadError ? (
          <View style={styles.content}>
            <Text accessibilityRole="header" style={styles.heading}>
              Kontrahenci
            </Text>
            {loadError ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {loadError}
              </Text>
            ) : (
              <Text style={styles.muted}>Wczytywanie zapisanych faktur…</Text>
            )}
          </View>
        ) : null
      ) : (
        <>
          <View style={styles.monthRow}>
            <Button
              label="‹"
              accessibilityLabel="Poprzedni miesiąc"
              disabled={month <= "2026-01"}
              onPress={() => changeMonth(-1)}
            />
            <Text accessibilityRole="header" style={styles.month}>
              {monthLabel}
            </Text>
            <Button
              label="›"
              accessibilityLabel="Następny miesiąc"
              disabled={month >= latestMonth}
              onPress={() => changeMonth(1)}
            />
          </View>
          <ScrollView
            key={mode}
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.content}
            contentOffset={{ x: 0, y: offsets.current[mode] }}
            onScroll={(event) => {
              offsets.current[mode] = event.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={32}
          >
            <Text accessibilityRole="header" style={styles.heading}>
              {mode === "home"
                ? "Pulpit"
                : mode === "invoices"
                  ? "Faktury"
                  : "Podatki i składki"}
            </Text>
            {loadError ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {loadError}
              </Text>
            ) : null}
            {loadedNip !== nip && !loadError ? (
              <Text style={styles.muted}>Wczytywanie danych miesiąca…</Text>
            ) : null}
            {loadedNip === nip && !loadError ? (
              <>
                {mode !== "home" ? (<View
                  style={[
                    styles.notice,
                    !syncedAt || syncError ? styles.warning : styles.ready,
                  ]}
                  accessibilityLiveRegion="polite"
                >
                  <Text style={styles.title}>{syncLabel}</Text>
                  <Text style={styles.muted}>{syncDetail}</Text>
                  {syncError ? (
                    <Text accessibilityRole="alert" style={styles.error}>
                      {syncError}
                    </Text>
                  ) : null}
                </View>) : null}
                {mode === "home" ? (
                  <>
                    <View style={styles.quickActions}>
                      <Button label={annualView?"Pokaż miesiąc":"Pokaż rok "+month.slice(0,4)} onPress={()=>setAnnualView(v=>!v)}/>
                      <Button label="Kalkulator B2B" onPress={()=>setShowForecast(true)}/>
                    </View>
                    {annualView?<View style={styles.card}>
                      <Text style={styles.title}>Podsumowanie roku {month.slice(0,4)}</Text>
                      {annual?<><Text style={styles.muted}>Przychód netto · {annual.revenueCount}/{annual.rows.length} miesięcy z danymi</Text>
                      <Text style={styles.total}>{annual.revenueCount?money(annual.revenue.toString(),"zł"):"—"}</Text>
                      <Text style={styles.muted}>Pełne wyliczenia: {annual.completeCount}/{annual.rows.length} miesięcy</Text>
                      {([["Na rękę",annual.remaining],["Średnio na rękę",annual.average],["Podatki i składki",annual.taxes],["Zakupy brutto",annual.costs]] as const).map(([label,value])=><View key={label} style={styles.taxRow}>
                        <Text style={styles.muted}>{label}</Text><Text style={styles.amount}>{annual.completeCount&&value!==null?money(value.toString(),"zł"):"—"}</Text>
                      </View>)}
                      <Text style={styles.muted}>Szacunki dla miesięcy z pełnymi danymi, bez uzupełniania braków zerami.</Text>
                      <AnnualEarningsChart rows={annual.rows}/>
                      {annual.rows.map(row=><Pressable key={row.month} accessibilityRole="button" onPress={()=>{onMonthChange(row.month);setAnnualView(false);}} style={styles.taxRow}>
                        <View style={styles.rowText}><Text style={styles.title}>{row.month}</Text><Text style={styles.muted}>Przychód: {row.net===null?"Brak danych":money(row.net.toString(),"zł")}</Text></View>
                        <Text style={styles.amount}>{row.earnings?money(row.earnings.remaining.toString(),"zł"):"Niepełne"}</Text>
                      </Pressable>)}</>:<Text style={styles.muted}>Wczytywanie danych roku lub brak konfiguracji.</Text>}
                    </View>:null}
                    {!annualView?<View style={styles.heroCard}>
                      <Text style={styles.muted}>Szacunkowo na rękę</Text>
                      <Text style={[styles.total, styles.heroAmount, earnings && earnings.remaining < 0n ? styles.error : earnings ? styles.approved : null]}>{earnings ? money(earnings.remaining.toString(),"zł") : "—"}</Text>
                      <Text style={styles.muted}>{earnings ? "Po zakupach i szacowanych podatkach · nie jest saldem konta." : "Wymaga pełnego importu i dostępnych wyliczeń podatkowych."}</Text>
                      {earnings ? <View style={{gap:4}}>
                        {([["Sprzedaż brutto",earnings.sales],["Zakupy brutto",earnings.costs],["VAT",earnings.vat],["Ryczałt",earnings.pit],["ZUS",earnings.zus]] as const).map(([label,amount])=><View key={label} style={styles.taxRow}>
                          <Text style={styles.muted}>{label}</Text><Text style={styles.amount}>{money(amount.toString(),"zł")}</Text>
                        </View>)}
                      </View> : null}
                      <Text style={styles.title}>Podatki i składki razem</Text>
                      <Text
                        style={styles.total}
                        accessibilityLabel={
                          total === "—" ? "Brak pełnego wyliczenia" : total
                        }
                      >
                        {total}
                      </Text>
                      {total !== "—" ? (
                        <Text style={styles.muted}>{estimate.provisional?.length ? "Wstępny szacunek za miesiąc" : "Szacunek za miesiąc"}</Text>
                      ) : null}
                      <MonthPaymentStatus
                        key={`home:${nip}:${month}`}
                        nip={nip}
                        month={month}
                        currentMonth={latestMonth}
                        liability={liability}
                        onChanged={()=>setPaymentRevision(v=>v+1)}
                        beforeCorrections={beforeCorrections}
                        summaryOnly
                      />
                      <Button
                        label="Zobacz rozliczenie"
                        onPress={() => onNavigate("taxes")}
                      />
                    </View>:null}
                    <View style={styles.card}>
                      <Text style={styles.title}>Najbliższe płatności i zadania</Text>
                      <Text style={styles.muted}>Zaległe oraz w ciągu 30 dni · szacunki</Text>
                      {nextPayments===null?<Text style={styles.muted}>Wczytywanie lub brak danych płatności.</Text>:nextPayments.length===0?<Text style={styles.muted}>Brak wykazanych płatności w tym okresie.</Text>:nextPayments.map(item=><Pressable key={item.month+item.key} accessibilityRole="button"
                        onPress={()=>{onMonthChange(item.month);onNavigate("taxes");}} style={styles.taxRow}>
                        <View style={styles.rowText}><Text style={styles.title}>{item.key==="pit"?"Ryczałt":item.key.toUpperCase()} · {item.month}</Text>
                        <Text style={item.overdue?styles.review:styles.muted}>{item.overdue?"Termin minął · ":""}{item.due.toLocaleDateString("pl-PL")}</Text></View>
                        <Text style={styles.amount}>{item.amountMinor===null?"Do ustalenia":money(item.amountMinor,"zł")}</Text>
                      </Pressable>)}
                      <Text style={styles.muted}>Wystaw faktury sprzedaży · {new Date(Number(latestMonth.slice(0,4)),Number(latestMonth.slice(5)),0).toLocaleDateString("pl-PL")}</Text>
                      <Text style={styles.muted}>Starsze miesiące bez potwierdzeń traktowane są jako opłacone zgodnie z przyjętym założeniem.</Text>
                    </View>
                    <View
                  style={[
                    styles.notice,
                    !syncedAt || syncError ? styles.warning : styles.ready,
                  ]}
                  accessibilityLiveRegion="polite"
                >
                  <Text style={styles.title}>{syncLabel}</Text>
                  <Text style={styles.muted}>{syncDetail}</Text>
                  {syncError ? (
                    <Text accessibilityRole="alert" style={styles.error}>
                      {syncError}
                    </Text>
                  ) : null}
                </View>
                    <View style={styles.card}>
                      <Text style={styles.title}>Faktury — podsumowanie netto</Text>
                      <View style={styles.quickActions}>
                        <View style={styles.metric}><Text style={styles.muted}>Sprzedaż · {summary.issuedCount}</Text><Text style={styles.metricAmount}>{summary.issuedNetPlnMinor !== null && (syncedAt || hasSourceInvoices) ? money(summary.issuedNetPlnMinor,"zł") : "—"}</Text></View>
                        <View style={styles.metric}><Text style={styles.muted}>Zakupy · {summary.receivedCount}</Text><Text style={styles.metricAmount}>{summary.receivedNetPlnMinor !== null && (syncedAt || hasSourceInvoices) ? money(summary.receivedNetPlnMinor,"zł") : "—"}</Text></View>
                      </View>
                      {!syncedAt ? <Text style={styles.review}>Import niepełny — widoczne tylko zapisane faktury.</Text> : null}
                    </View>
                    {settingsError ? (
                      <Button
                        primary
                        label="Sprawdź ustawienia podatkowe"
                        onPress={() => onSettings("tax")}
                      />
                    ) : !settingsLoaded ? null : !settingsForMonth(
                        taxSettings,
                        month,
                      ) ? (
                      <Button
                        primary
                        label="Ustaw podatki"
                        onPress={() => onSettings("tax")}
                      />
                    ) : !syncedAt || syncError ? (
                      syncAction
                    ) : estimate.missing.some((reason) =>
                        reason.startsWith("Uzupełnij kwoty PLN") || reason.startsWith("Korekta KSeF"),
                      ) ? (
                      <Button
                        primary
                        label="Przejrzyj faktury"
                        onPress={() => onNavigate("invoices")}
                      />
                    ) : null}
                    <FreeListRow
                      icon="documents-outline"
                      title="Faktury w tym miesiącu"
                      subtitle={
                        syncedAt || hasSourceInvoices
                          ? `Sprzedaż: ${summary.issuedCount} · Zakupy: ${summary.receivedCount}`
                          : "Brak potwierdzonego importu"
                      }
                      onPress={() => onNavigate("invoices")}
                    />
                  </>
                ) : null}
                {mode === "invoices" ? (
                  <>
                    {syncAction}
                    <Button label="Kontrahenci" onPress={()=>onNavigate("counterparties")} />
                    <TextInput accessibilityLabel="Szukaj faktur" placeholder="Numer, kontrahent, data lub kwota"
                      placeholderTextColor={c.secondary} value={invoiceSearch} onChangeText={value=>{setInvoiceSearch(value);setExpanded(null);}}
                      style={{borderWidth:1,borderColor:c.border,borderRadius:12,padding:12,color:c.text}} />
                    <View style={styles.filters}>
                      {(
                        [
                          ["all", "Wszystkie"],
                          ["issued", "Sprzedaż"],
                          ["received", "Zakupy"],
                        ] as const
                      ).map(([value, label]) => (
                        <Button
                          key={value}
                          label={label}
                          selected={direction === value}
                          onPress={() => {
                            setDirection(value);
                            setExpanded(null);
                          }}
                        />
                      ))}
                    </View>
                    <Text style={styles.muted}>
                      Zapisane · sprzedaż {summary.issuedCount} · zakupy{" "}
                      {summary.receivedCount}
                    </Text>
                    {incomplete.length > 0 ? (
                      <Text accessibilityRole="alert" style={styles.review}>
                        Faktury wymagające ręcznej weryfikacji: {incomplete.length}. Nie są uwzględnione w podatkach.
                      </Text>
                    ) : null}
                    {incomplete.filter(item => direction === "all" || direction === item.direction).map(item => (
                      <View key={item.ksefId} style={styles.card}>
                        <Text style={styles.review}>Wymaga weryfikacji — poza obliczeniami podatków</Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Sprawdź problematyczną fakturę ${item.invoiceNumber ?? item.ksefId}`}
                          accessibilityState={{ expanded: expandedIncomplete === item.ksefId }}
                          onPress={() => setExpandedIncomplete(current => current === item.ksefId ? null : item.ksefId)}
                        >
                          <Text style={styles.title}>{item.invoiceNumber ?? "Numer faktury nieznany"}</Text>
                          <Text style={styles.muted}>KSeF: {item.ksefId}</Text>
                          <Text style={styles.error}>Problem: {item.reason}</Text>
                          <Text style={styles.muted}>{expandedIncomplete === item.ksefId ? "Ukryj szczegóły" : "Pokaż szczegóły do ręcznej weryfikacji"}</Text>
                        </Pressable>
                        {expandedIncomplete === item.ksefId ? (
                          <View>
                            <Text style={styles.muted}>Typ: {item.kind ?? "nieustalony"} · {item.direction === "issued" ? "sprzedaż" : "zakup"}</Text>
                            <Text style={styles.muted}>Data: {item.issueDate ?? "nieustalona"}</Text>
                            <Text style={styles.muted}>Sprzedawca: {item.sellerName ?? "nieustalony"}</Text>
                            <Text style={styles.muted}>Waluta: {item.currency ?? "nieustalona"}</Text>
                            <Text style={styles.muted}>Netto: {item.netMinor !== undefined ? money(item.netMinor, item.currency ?? "zł") : "nieustalone"}</Text>
                            <Text style={styles.muted}>VAT: {item.vatMinor !== undefined ? money(item.vatMinor, item.currency ?? "zł") : "nieustalony"}</Text>
                            <Text style={styles.muted}>Brutto: {item.grossMinor !== undefined ? money(item.grossMinor, item.currency ?? "zł") : "nieustalone"}</Text>
                            <Button
                              label={copiedIncomplete === item.ksefId ? "Skopiowano numer KSeF" : "Kopiuj numer KSeF"}
                              onPress={() => {
                                void Clipboard.setStringAsync(item.ksefId).then(() => setCopiedIncomplete(item.ksefId));
                              }}
                            />
                            <Text style={styles.muted}>Znajdź dokument po numerze KSeF i porównaj z oryginałem. Ponowna synchronizacja spróbuje odzyskać brakujące dane.</Text>
                          </View>
                        ) : null}
                      </View>
                    ))}
                    {projection.unresolved.map((issue) => (
                      <Text
                        accessibilityRole="alert"
                        key={issue.ksefId}
                        style={styles.error}
                      >
                        Korekta {issue.ksefId}: {issue.reason}
                      </Text>
                    ))}
                    {visible.length === 0 && incomplete.length === 0 ? (
                      <Text style={styles.muted}>
                        {syncedAt
                          ? "Brak faktur dla wybranego filtra."
                          : "Brak zapisanych faktur dla tego okresu."}
                      </Text>
                    ) : (
                      visible.filter(invoice=>expanded===null||invoice.ksefId===expanded).map((invoice) => {
                        const original = documents.get(invoice.ksefId)!;
                        const review = sourceReview(original, invoiceReviews[invoice.ksefId], invoice.financialCorrection);
                        const exceptional =
                          invoice.kind !== "standard" ||
                          invoice.currency !== "PLN";
                        const corrections = invoice.sourceKsefIds.slice(1).map(id => documents.get(id)!);
                        const automatic = !exceptional;
                        const ready = automatic || (resolveInvoicePln(original, review, supplierVatRules) !== null &&
                          corrections.every(doc => !hasCorrectionAmounts(doc) || resolveInvoicePln(
                            { ...doc, correctionAmountMode: "delta" }, invoiceReviews[doc.ksefId], supplierVatRules) !== null));
                        const open = expanded === invoice.ksefId;
                        const party = invoiceCounterparty(invoice);
                        return (
                          <View style={styles.card} key={invoice.ksefId}>
                            {open?<Button label="‹ Wszystkie faktury" onPress={()=>setExpanded(null)}/>:null}
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ expanded: open }}
                              style={styles.invoiceRow}
                              onPress={() =>
                                setExpanded(open ? null : invoice.ksefId)
                              }
                            >
                              <Ionicons
                                name={invoice.direction === "issued" ? "arrow-up-circle-outline" : "arrow-down-circle-outline"}
                                size={26}
                                color={invoice.direction === "issued" ? c.success : c.secondary}
                                accessible={false}
                              />
                              <View style={styles.rowText}>
                                <Text style={styles.title}>
                                  {party?.name ?? party?.nip ?? invoice.invoiceNumber ??
                                    (invoice.direction === "issued" ? "Sprzedaż" : "Zakup")}
                                </Text>
                                <Text style={styles.muted}>
                                  {invoice.direction === "issued" ? invoice.saleDate ?? invoice.issueDate : invoice.issueDate}
                                  {invoice.invoiceNumber
                                    ? invoice.direction === "issued"
                                      ? " · Sprzedaż"
                                      : " · Zakup"
                                    : ""}
                                  {invoice.correctionCount
                                    ? " · Po korekcie"
                                    : ""}
                                </Text>
                                {invoice.invoiceNumber ? <Text style={styles.muted} numberOfLines={1}>{invoice.invoiceNumber}</Text> : null}
                                <Text
                                  style={
                                    ready
                                      ? styles.approved
                                      : styles.review
                                  }
                                >
                                  {automatic ? "Kwoty z KSeF" : ready ? "Kwoty PLN dostępne" : "Uzupełnij dane rozliczenia"}
                                </Text>
                              </View>
                              <Text style={styles.amount}>
                                {money(invoice.grossMinor, invoice.currency)}
                              </Text>
                              <Ionicons
                                name={open ? "chevron-up" : "chevron-forward"}
                                size={16}
                                color={c.secondary}
                                accessible={false}
                              />
                            </Pressable>
                            {open ? (
                              <>
                                <Text selectable style={styles.muted}>KSeF: {invoice.lastDocumentKsefId}</Text>
                                {invoice.saleDate && invoice.saleDate !== invoice.issueDate ? <Text style={styles.muted}>Data wystawienia: {invoice.issueDate} · Data sprzedaży: {invoice.saleDate}</Text> : null}
                                {invoice.correctionCount ? (
                                  <Text style={styles.muted}>
                                    Ostatnia korekta:{" "}
                                    {invoice.lastCorrectionDate}
                                  </Text>
                                ) : null}
                                <View style={styles.detailDivider}/>
                                {([["Netto",invoice.netMinor],["VAT",invoice.vatMinor],["Brutto",invoice.grossMinor]] as const).map(([label,value])=><View key={label} style={styles.taxRow}><Text style={styles.muted}>{label}</Text><Text style={styles.amount}>{money(value,invoice.currency)}</Text></View>)}
                                {party ? (
                                  <FreeListRow
                                    icon="people-outline"
                                    title={
                                      party.name ?? party.nip ?? "Kontrahent"
                                    }
                                    subtitle="Zobacz historię kontrahenta"
                                    onPress={() => {
                                      setPartyFocus(party);
                                      onNavigate("counterparties");
                                    }}
                                  />
                                ) : null}
                                {settingsLoaded && !settingsError ? (
                                  exceptional ? (
                                    <ExceptionalInvoiceEditor
                                      nip={nip}
                                      invoice={original}
                                      review={review}
                                      rules={supplierVatRules}
                                      onSaved={() =>
                                        setFactsRevision((value) => value + 1)
                                      }
                                    />
                                  ) : (
                                    <InvoiceReviewEditor
                                      nip={nip}
                                      invoice={invoice}
                                      review={review}
                                      supplierRules={supplierVatRules}
                                      onSaved={() =>
                                        setFactsRevision((value) => value + 1)
                                      }
                                    />
                                  )
                                ) : (
                                  <Text style={styles.muted}>
                                    Ustawienia odliczenia VAT są jeszcze
                                    niedostępne.
                                  </Text>
                                )}
                                {corrections.length ? <View style={styles.card}>
                                  <Text style={styles.title}>Dokumenty korygujące</Text>
                                  {corrections.map(doc => (
                                    <View key={doc.ksefId}>
                                      <Text style={styles.muted}>{doc.issueDate} · {doc.ksefId} · {money(doc.grossMinor, doc.currency)}</Text>
                                      {hasCorrectionAmounts(doc) && (doc.currency !== "PLN" ||
                                        doc.correctionTiming === "3" ||
                                        doc.issueDate.slice(0, 7) !== (review?.accountingMonth ?? invoice.saleDate ?? invoice.issueDate).slice(0, 7)) ?
                                        <ExceptionalInvoiceEditor nip={nip} invoice={doc} review={invoiceReviews[doc.ksefId]}
                                          rules={supplierVatRules} onSaved={() => setFactsRevision(value => value + 1)} /> : null}
                                    </View>
                                  ))}
                                </View> : null}
                              </>
                            ) : null}
                          </View>
                        );
                      })
                    )}
                  </>
                ) : null}
                {mode === "taxes" ? (
                  <>
                    {taxRows}
                    <View style={styles.card}>
                      <Text style={styles.title}>Podpowiedzi do rozliczenia</Text>
                      <Text style={styles.muted}>Szacunki na podstawie dostępnych danych. Sprawdź z właściwym formularzem przed wysłaniem. PIT: miesięczna wpłata, nie miesięczny PIT-28.</Text>
                      {taxFormSuggestions(estimate).map(group => <View key={group.title}>
                        <Text style={styles.title}>{group.title}</Text>
                        {group.rows.map(row => <Pressable key={row.label} accessibilityRole="button"
                          accessibilityLabel={"Kopiuj "+row.label} style={styles.taxRow}
                          onPress={()=>void Clipboard.setStringAsync(copyableAmount(row.minor))}>
                          <Text style={styles.muted}>{row.label}</Text>
                          <Text style={styles.amount}>{money(row.minor,"zł")} · Kopiuj</Text>
                        </Pressable>)}
                      </View>)}
                    </View>
                    <MonthPaymentStatus
                      key={`${nip}:${month}`}
                      nip={nip}
                      month={month}
                      currentMonth={latestMonth}
                      liability={liability}
                        onChanged={()=>setPaymentRevision(v=>v+1)}
                      beforeCorrections={beforeCorrections}
                    />
                    {settingsError ? (
                      <Text accessibilityRole="alert" style={styles.error}>
                        Nie można odczytać ustawień podatkowych.
                      </Text>
                    ) : null}
                    {[...estimate.missing, ...(estimate.provisional ?? [])].map((reason) => (
                      <Text key={reason} style={styles.review}>
                        • {reason}
                      </Text>
                    ))}
                    <Button
                      label={
                        showBreakdown
                          ? "Ukryj szczegóły wyliczenia"
                          : "Jak policzono"
                      }
                      onPress={() => setShowBreakdown((value) => !value)}
                    />
                    {showBreakdown ? (
                      <View style={styles.card}>
                        <Text style={styles.title}>Faktury i VAT</Text>
                        <Text style={styles.muted}>
                          KSeF: {summary.issuedCount} sprzedaży,{" "}
                          {summary.receivedCount} zakupów
                        </Text>
                        {syncedAt &&
                        summary.issuedNetPlnMinor !== null &&
                        summary.issuedVatPlnMinor !== null ? (
                          <Text style={styles.muted}>
                            Sprzedaż KSeF: netto{" "}
                            {money(summary.issuedNetPlnMinor, "zł")} · VAT{" "}
                            {money(summary.issuedVatPlnMinor, "zł")}
                          </Text>
                        ) : null}
                        {syncedAt && summary.receivedVatPlnMinor !== null ? (
                          <Text style={styles.muted}>
                            VAT z faktur zakupu przed odliczeniami:{" "}
                            {money(summary.receivedVatPlnMinor, "zł")}
                          </Text>
                        ) : null}
                        {estimate.vatCarryForwardPln !== undefined ? (
                          <Text style={styles.muted}>
                            VAT do przeniesienia: {estimate.vatCarryForwardPln}{" "}
                            zł
                          </Text>
                        ) : null}
                        <Text style={styles.muted}>
                          Synchronizacja KSeF nie potwierdza pełnego przychodu z ewidencji.
                          Jeśli brakuje przychodów spoza KSeF, uzupełnij potwierdzony całkowity przychód w danych odpowiednich miesięcy.
                        </Text>
                        {estimate.breakdown ? (
                          <>
                            <View style={styles.detailDivider}/>
                            <Text style={styles.title}>Przychód i ryczałt</Text>
                            <Text style={styles.muted}>Przychód KSeF: {money(estimate.breakdown.ksefRevenueMinor, "zł")}</Text>
                            <Text style={styles.muted}>Przychód do PIT: {money(estimate.breakdown.recognizedRevenueMinor, "zł")}</Text>
                            <Text style={styles.muted}>Przychód narastająco: {money(estimate.breakdown.ytdRevenueMinor, "zł")}</Text>
                            <Text style={styles.muted}>Składki społeczne zapłacone narastająco: {money(estimate.breakdown.ytdPaidSocialMinor, "zł")}</Text>
                            <View style={styles.detailDivider}/>
                            <Text style={styles.title}>Składki ZUS</Text>
                            <Text style={styles.muted}>Przychód bieżącego roku po składkach (informacyjnie): {money(estimate.breakdown.zusRevenueBaseMinor, "zł")}</Text>
                            <Text style={styles.muted}>
                              Podstawa wyboru progu: {estimate.breakdown.healthBandSource === "priorYear"
                                ? "poprzedni rok — " + money(estimate.breakdown.priorYearRevenueMinor, "zł")
                                : "domyślny szacunek powyżej 300 000 zł (brak danych poprzedniego roku)"}
                            </Text>
                            <Text style={styles.muted}>Próg ZUS: {estimate.breakdown.healthBand === "HIGH" ? "powyżej 300 000 zł" : estimate.breakdown.healthBand === "MEDIUM" ? "60 000–300 000 zł" : "do 60 000 zł"}</Text>
                            <Text style={styles.muted}>Składka zdrowotna należna: {money(estimate.breakdown.healthDueMinor, "zł")}</Text>
                            <Text style={styles.muted}>Składka zdrowotna zapłacona / przyjęta: {money(estimate.breakdown.healthPaidMinor, "zł")}</Text>
                            <View style={styles.detailDivider}/>
                            <Text style={styles.title}>Podstawa opodatkowania</Text>
                            <Text style={styles.muted}>Odliczenie zdrowotne PIT: {money(estimate.breakdown.healthDeductionMinor, "zł")}</Text>
                            <Text style={styles.muted}>Podstawa PIT: {estimate.breakdown.taxableBasePln} zł</Text>
                          </>
                        ) : null}
                        {estimate.assumptions?.map((assumption) => (
                          <Text key={assumption} style={styles.review}>
                            {assumption}
                          </Text>
                        ))}
                      </View>
                    ) : null}
                    <Button
                      label={
                        showFacts
                          ? "Ukryj dane miesiąca"
                          : "Uzupełnij dane miesiąca"
                      }
                      onPress={() => setShowFacts((value) => !value)}
                    />
                    {showFacts ? (
                      <MonthlyTaxFactsEditor
                        nip={nip}
                        month={month}
                        onSaved={() => setFactsRevision((value) => value + 1)}
                      />
                    ) : null}
                  </>
                ) : null}
              </>
            ) : null}
          </ScrollView>
        </>
      )}
    </View>
  );
}

function Button({
  label,
  accessibilityLabel,
  onPress,
  disabled,
  primary,
  selected,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        primary && styles.primary,
        selected && styles.selected,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.buttonLabel, primary && styles.primaryLabel]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  hidden: { display: "none" },
  content: { padding: 16, paddingBottom: 24, gap: 12 },
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  month: {
    flex: 1,
    textAlign: "center",
    color: c.text,
    fontWeight: "700",
    textTransform: "capitalize",
  },
  heading: { ...ui.type.title, color: c.text },
  quickActions: { flexDirection: "row", flexWrap: "wrap", gap: ui.space.sm },
  metric: { flex: 1, minWidth: 120, gap: ui.space.xs, padding: ui.space.md, backgroundColor: c.surfaceMuted, borderRadius: ui.radius.control },
  metricAmount: { fontSize: 19, fontWeight: "700", color: c.text, fontVariant: ["tabular-nums"] },
  heroAmount: { fontSize: 34 },
  detailDivider: { height: 1, backgroundColor: c.border, marginVertical: ui.space.sm },
  title: { fontSize: 16, fontWeight: "700", color: c.text },
  muted: { color: c.secondary, lineHeight: 20 },
  notice: {
    gap: 4,
    borderRadius: ui.radius.control,
    padding: ui.space.md,
    backgroundColor: c.infoSoft,
  },
  warning: { backgroundColor: c.warningSoft },
  ready: { backgroundColor: c.successSoft },
  card: {
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 6,
  },
  heroCard: {
    padding: ui.space.lg,
    gap: ui.space.sm,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 16,
    backgroundColor: c.surface,
  },
  total: {
    fontSize: 29,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    color: c.text,
  },
  taxRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 7,
    gap: 8,
  },
  rowText: { flex: 1, gap: 2 },
  amount: {
    color: c.text,
    fontSize: 17,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    flexShrink: 1,
    textAlign: "right",
  },
  invoiceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 48,
    gap: 8,
  },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  button: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  buttonLabel: { fontWeight: "700", color: c.text, textAlign: "center" },
  primary: { backgroundColor: c.accent, borderColor: c.accent },
  primaryLabel: { color: c.onAccent },
  selected: { backgroundColor: c.accentSoft, borderColor: c.accent },
  disabled: { opacity: 0.5 },
  approved: { color: c.success, fontWeight: "600" },
  review: { color: c.warning, fontWeight: "600" },
  error: { color: c.danger },
});

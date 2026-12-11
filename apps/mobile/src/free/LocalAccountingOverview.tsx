import { isDemo } from "./demoProfile";
import { ManualInvoiceEditor } from "./ManualInvoiceEditor";
import { readManualInvoices } from "./manualInvoiceStorage";
import { manualAmounts, potentialDuplicate, manualDirection, manualMarket, type ManualInvoice } from "./manualInvoices";
import { ExceptionalInvoiceEditor } from "./ExceptionalInvoiceEditor";
import { loadSupplierVatRules } from "./supplierVatStorage";
import type { SupplierVatRules } from "./purchaseVatRules";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { readInvoiceLedger } from "./jsonInvoiceLedger";
import { readIncompleteKsefInvoices, type IncompleteKsefInvoice } from "./incompleteKsefInvoices";
import { synchronizeKsefHistory } from "./synchronizeKsefHistory";
import { synchronizeKsefMonth } from "./synchronizeKsefMonth";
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
  estimateTaxHistory,
  paymentLiability,
  monthsSince2026,
  type CompleteTaxEstimate,
} from "./completeTaxEstimate";
import { loadMonthlyTaxFacts, type MonthlyTaxFacts } from "./monthlyTaxFacts";
import {
  loadMonthInvoiceReviews,
  type InvoiceReview,
} from "./monthlyInvoiceReview";
import { InvoiceReviewEditor } from "./InvoiceReviewEditor";
import { MonthPaymentStatus, obligationLabels } from "./MonthPaymentStatus";
import { MonthlyTaxFactsEditor } from "./MonthlyTaxFactsEditor";
import { loadKsefCredentialMetadata } from "./ksefCredentials";
import { useNetworkState } from "expo-network";
import { sourceReview } from "./ksefTaxEntries";
import { resolveInvoicePln } from "./invoicePlnAmounts";
import { describePayment, loadPaymentRecords, type ObligationKey } from "./monthlyPaymentStatus";
import { upcomingPayments, upcomingPaymentMonths } from "./upcomingPayments";
import { freeColors as c } from "./freePalette";
import { freeUi as ui } from "./freeUi";
import { FreeListRow } from "./FreeListRow";
import { LocalCounterparties } from "./LocalCounterparties";
import { taxFormSuggestions, copyableAmount } from "./taxFormSuggestions";
import { formatMinorUnits, formatMinorUnitsSummary as money } from "../utils/money";
import { taxDeadline } from "./taxDeadlines";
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
type Panel = "month" | "sync" | "year" | "forecast" | "reminders" | "obligation" | "facts";
const obligationKeys = ["pit", "vat", "zus"] as const;

function formatMonth(month: string) {
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString("pl-PL", {
    month: "long", year: "numeric", timeZone: "UTC",
  });
}
export type WorkspaceMode = AccountingMode | "counterparties";
type Props = {
  nip: string;
  mode: WorkspaceMode;
  active: boolean;
  startSync: boolean;
  refreshRequest: number;
  notificationObligation: ObligationKey | null;
  onNotificationOpened: () => void;
  onSyncStarted: () => void;
  month: string;
  latestMonth: string;
  onMonthChange: (month: string) => void;
  settingsRevision: number;
  onNavigate: (screen: WorkspaceMode) => void;
  onSettings: (
    section: "tax" | "ksef" | "suppliers" | "reminders",
    supplierNip?: string,
  ) => void;
};
export function LocalAccountingOverview({
  nip,
  mode,
  active,
  startSync,
  refreshRequest,
  notificationObligation,
  onNotificationOpened,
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
  const [expandedIncomplete, setExpandedIncomplete] = useState<string | null>(null);
  const [invoiceSection, setInvoiceSection] = useState<"review" | "corrections" | null>(null);
  const [showIncomeBreakdown, setShowIncomeBreakdown] = useState(false);
  const [partyFocus, setPartyFocus] =
    useState<ReturnType<typeof invoiceCounterparty>>(null);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [factsRevision, setFactsRevision] = useState(0);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [obligation, setObligation] = useState<ObligationKey>("pit");
  const [fromReminders, setFromReminders] = useState(false);
  const [factsFromObligation, setFactsFromObligation] = useState(false);
  const annualView = panel === "year";

  function backFromPanel() {
    if (panel === "facts" && factsFromObligation) setPanel("obligation");
    else if (panel === "obligation" && fromReminders) setPanel("reminders");
    else setPanel(null);
  }
  const closePanel = useEffectEvent(backFromPanel);
  const [panelMode, setPanelMode] = useState(mode);
  if (panelMode !== mode) {
    setPanelMode(mode);
    setPanel(null);
  }
  useEffect(() => {
    if (!active || !panel) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      closePanel();
      return true;
    });
    return () => subscription.remove();
  }, [active, panel]);
  const openNotification = useEffectEvent((key: ObligationKey) => {
    setObligation(key);
    setFromReminders(false);
    setPanel("obligation");
    onNotificationOpened();
  });
  useEffect(() => {
    if (active && mode === "taxes" && notificationObligation) openNotification(notificationObligation);
  }, [active, mode, notificationObligation]);

  const [paymentRevision,setPaymentRevision]=useState(0);
  const [paymentHistory,setPaymentHistory]=useState<Record<string, Awaited<ReturnType<typeof loadPaymentRecords>>> | null>(null);
  useEffect(()=>{
    let live=true;
    setPaymentHistory(null);
    const periods=monthsSince2026(latestMonth);
    void Promise.all(periods.map(async m=>[m,await loadPaymentRecords(nip,m)] as const))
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
  }, [nip, settingsRevision, factsRevision]);

  const backFromInvoice = useEffectEvent(returnFromInvoice);
  useEffect(() => {
    if (!active || mode !== "invoices" || (expanded === null && expandedIncomplete === null) || panel) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        backFromInvoice();
        return true;
      },
    );
    return () => subscription.remove();
  }, [active, mode, expanded, expandedIncomplete, panel]);

  const [ledger, setLedger] = useState<InvoiceLedger>({
    taxpayerNip: nip,
    invoices: [],
  });
  const [manualRows,setManualRows]=useState<ManualInvoice[]|null>(null);
  const [manualError,setManualError]=useState(false);
  const [manualEditor,setManualEditor]=useState<ManualInvoice|"new"|null>(null);
  useEffect(()=>{let live=true;setManualRows(null);setManualError(false);void readManualInvoices(nip).then(rows=>{if(live)setManualRows(rows);}).catch(()=>{if(live)setManualError(true);});return()=>{live=false;};},[nip]);
  useEffect(()=>{setManualEditor(null);},[month,mode]);
  useEffect(()=>{if(!active||!manualEditor)return;const subscription=BackHandler.addEventListener("hardwareBackPress",()=>{setManualEditor(null);return true;});return()=>subscription.remove();},[active,manualEditor]);
  const combinedLedger=useMemo(()=>({...ledger,manualInvoices:manualRows??[]}),[ledger,manualRows]);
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
  const retryPending = remaining > 0;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => {
      setForeground(state === "active");
      setClock(Date.now());
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!foreground || !retryPending) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [foreground, retryPending]);
  useEffect(() => {
    let live = true;
    void readKsefSyncState(nip).then(state => {
      if (!live) return;
      if (state.retryAt) restoreKsefCooldown(state.retryAt);
      setClock(Date.now());
      setSyncState(state);
    }).catch(() => { if (live) { setSyncState({}); setSyncError("Nie można odczytać stanu synchronizacji."); } });
    return () => { live = false; };
  }, [nip]);
  const [incomplete, setIncomplete] = useState<IncompleteKsefInvoice[]>([]);
  const [copiedIncomplete, setCopiedIncomplete] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<string | null>(null);
  const [syncRevision, setSyncRevision] = useState(0);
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
          setFactsMonth(latestMonth);
        }
      })
      .catch(() => {
        if (live) setFactsError(true);
      });
    return () => {
      live = false;
    };
  }, [nip, latestMonth, factsRevision, settingsRevision]);
  useEffect(() => {
    let live = true;
    void readIncompleteKsefInvoices(nip, month)
      .then(rows => { if (live) setIncomplete(rows); })
      .catch(() => { if (live) setIncomplete([]); });
    return () => { live = false; };
  }, [nip, month, syncRevision]);

  async function sync(selectedMonth?: string) {
    if (selectedMonth && selectedMonth > latestMonth) return;
    if (isDemo(nip) || syncInProgress.current || credential !== "saved" || offline || !syncState || (syncState.retryAt ?? 0) > Date.now()) return;
    syncInProgress.current = true;
    setSyncing(true);
    setSyncError(null);
    try {
      if (selectedMonth) {
        setSyncProgress(`Import faktur: ${formatMonth(selectedMonth)}`);
        await synchronizeKsefMonth(nip, selectedMonth, { paced: selectedMonth !== latestMonth });
        const completed: KsefSyncState = syncState.completedAt ? { completedAt: syncState.completedAt } : {};
        await writeKsefSyncState(nip, completed);
        setSyncState(completed);
      } else {
        await synchronizeKsefHistory(
          nip,
          (current, total, target) => setSyncProgress(`Synchronizacja ${current}/${total}: ${target}`),
          undefined,
          target => setSyncProgress(`Import historii: oczekiwanie na ${target} (1 min).`),
          async () => {
            const [saved, links] = await Promise.all([readInvoiceLedger(nip), loadCorrectionLinks(nip)]);
            setLedger(saved);
            setCorrectionLinks(links);
            setSyncRevision(value => value + 1);
          },
        );
        const completed = { completedAt: new Date().toISOString() };
        await writeKsefSyncState(nip, completed);
        setSyncState(completed);
      }
      const [saved, links] = await Promise.all([
        readInvoiceLedger(nip),
        loadCorrectionLinks(nip),
      ]);
      setLedger(saved);
      setCorrectionLinks(links);
    } catch (reason) {
      const limit = findKsefRateLimit(reason);
      const nextState: KsefSyncState = {
        ...(syncState.completedAt ? { completedAt: syncState.completedAt } : {}),
        ...(limit ? { retryAt: limit.retryAt, retryMonth: selectedMonth } : {}),
      };
      setClock(Date.now());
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
      setSyncRevision(value => value + 1);
    }
  }
  const resumeSync = useEffectEvent(() => { void sync(syncState?.retryMonth); });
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

  const handledRefresh = useRef(0);
  const refreshSelected = useEffectEvent(() => {
    setPanel("sync");
    void sync(month);
  });
  useEffect(() => {
    if (!active || refreshRequest === 0 || handledRefresh.current === refreshRequest) return;
    handledRefresh.current = refreshRequest;
    refreshSelected();
  }, [active, refreshRequest]);

  const projection = useMemo(
    () => projectEffectiveInvoices(ledger.invoices.filter(invoice => invoice.issueDate >= "2026-01-01"), correctionLinks),
    [ledger.invoices, correctionLinks],
  );
  const missingBuyerIdentity = useMemo(
    () => ledger.invoices.some(needsBuyerIdentity),
    [ledger.invoices],
  );
  const summary = useMemo(
    () => summarizeKsefMonth(combinedLedger, month, correctionLinks, invoiceReviews),
    [combinedLedger, month, correctionLinks, invoiceReviews],
  );
  const documents = useMemo(() => new Map(ledger.invoices.map(invoice => [invoice.ksefId, invoice])), [ledger.invoices]);
  const formatSync = (value: string) =>
    new Date(value).toLocaleString("pl-PL", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  // One calculation snapshot for all accounting surfaces. Selecting a month or
  // switching tabs must not reload facts or change the calculation inputs.
  const accountingReady = loadedNip === nip && manualRows !== null &&
    factsMonth === latestMonth && settingsLoaded && !settingsError;
  const estimatesByMonth = useMemo(() => {
    if (!accountingReady) return null;
    return estimateTaxHistory(combinedLedger,taxSettings,latestMonth,factsHistory,invoiceReviews,supplierVatRules,correctionLinks);
  }, [accountingReady,latestMonth,combinedLedger,taxSettings,factsHistory,invoiceReviews,supplierVatRules,correctionLinks]);
  const estimate: CompleteTaxEstimate = estimatesByMonth?.[month] ?? {
    missing: [
      manualError ? "Nie można odczytać faktur spoza KSeF." : factsError
        ? "Nie można odczytać danych podatkowych miesiąca."
        : "Wczytywanie danych księgowych miesiąca",
    ],
  };
  const liability = paymentLiability(estimate);
  const annual=useMemo(()=>{
    if(mode!=="home"||!annualView||!estimatesByMonth)return null;
    return annualEarnings(monthsSince2026(latestMonth).filter(m=>m.slice(0,4)===month.slice(0,4)).map(m=>({
      summary:summarizeKsefMonth(combinedLedger,m,correctionLinks,invoiceReviews),covered:Boolean(ledger.synchronizedMonths?.[m]),
      tax:estimatesByMonth[m]!
    })));
  },[mode,annualView,estimatesByMonth,month,latestMonth,combinedLedger,ledger.synchronizedMonths,invoiceReviews,correctionLinks]);
  const nextPayments=useMemo(()=>{
    if(mode!=="home"||!paymentHistory||!estimatesByMonth)return null;
    const periods=monthsSince2026(latestMonth).map(m=>({month:m,marks:paymentHistory[m]?.marks ?? {},
      estimate:estimatesByMonth[m]!}));
    return upcomingPayments(periods,latestMonth,new Date());
  },[mode,paymentHistory,estimatesByMonth,latestMonth]);
  const monthly = projection.invoices.filter((invoice) =>
    invoiceDisplayMonth(invoice) === month,
  );
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [newestFirst,setNewestFirst]=useState(true);
  const query = invoiceSearch.trim().toLocaleLowerCase("pl");
  const matches = (fields: (string | undefined)[]) =>
    !query || fields.some(value => value?.toLocaleLowerCase("pl").includes(query));
  const hasDirection = (value: "issued" | "received") => direction === "all" || direction === value;
  const manualGross = (invoice: ManualInvoice) => {
    const amounts = manualAmounts(invoice);
    return (amounts.net + (manualDirection(invoice) === "issued" ? amounts.output : 0n)).toString();
  };
  const visibleInvoices = [
    ...monthly.filter(invoice => {
      const party = invoiceCounterparty(invoice);
      return hasDirection(invoice.direction) && matches([
        invoice.invoiceNumber, invoice.ksefId, invoice.issueDate, invoice.saleDate, party?.name, party?.nip,
        money(invoice.grossMinor, invoice.currency), formatMinorUnits(invoice.grossMinor, invoice.currency),
      ]);
    }).map(invoice => ({
      source: "ksef" as const, invoice, id: invoice.ksefId,
      date: invoice.direction === "issued" ? invoice.saleDate ?? invoice.issueDate : invoice.issueDate,
    })),
    ...(manualRows ?? []).filter(invoice =>
      invoice.month === month && hasDirection(manualDirection(invoice)) && matches([
        invoice.supplier, invoice.number, invoice.vatId, invoice.taxDate,
        money(manualGross(invoice), "zł"), formatMinorUnits(manualGross(invoice), "zł"),
        formatMinorUnits(invoice.netMinor, invoice.currency),
      ]),
    ).map(invoice => ({ source: "manual" as const, invoice, id: invoice.id, date: invoice.taxDate })),
  ].sort((a, b) => (newestFirst ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date))
    || a.source.localeCompare(b.source) || a.id.localeCompare(b.id));
  const visibleIncomplete = incomplete.filter(item =>
    (direction === "all" || direction === item.direction) &&
    (!query || [item.invoiceNumber, item.ksefId].some(value => value?.toLocaleLowerCase("pl").includes(query))),
  );
  const monthIssues = projection.unresolved.filter(issue => documents.get(issue.ksefId)?.issueDate.startsWith(month));
  
  const syncedAt = ledger.synchronizedMonths?.[month];
  const earnings = monthlyEarnings(summary,estimate,Boolean(syncedAt));
  const hasSourceInvoices = monthly.length > 0 || ledger.invoices.some((invoice) =>
    invoice.issueDate.startsWith(month),
  );
  const syncLabel = isDemo(nip) ? "DEMO — faktury przykładowe" : syncing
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
            : hasSourceInvoices || incomplete.length > 0
              ? "Niepełny import"
              : "Miesiąc przed synchronizacją";
  const syncDetail =
    isDemo(nip) ? "Dane fikcyjne, bez połączenia z KSeF." : syncProgress ??
    (remaining > 0
      ? `Wznowienie ${syncState?.retryMonth ? formatMonth(syncState.retryMonth) : "historii"} za ${Math.floor(remaining / 60)} min ${remaining % 60} s. Import zostanie wznowiony w aktywnej aplikacji.`
      : syncedAt
      ? `Ostatni zakończony import miesiąca: ${formatSync(syncedAt)}`
      : monthly.length
        ? "Zapisane faktury są dostępne."
        : "Brak potwierdzonego wyniku importu.");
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
  const paymentEstimates = {
    pit: estimate.pitPayablePln === undefined ? undefined : (BigInt(estimate.pitPayablePln) * 100n).toString(),
    vat: estimate.vatPayablePln === undefined ? undefined : (BigInt(estimate.vatPayablePln) * 100n).toString(),
    zus: estimate.zusPayableMinor,
  };
  const syncNeedsAttention = !syncedAt || Boolean(syncError) || offline || syncing || remaining > 0;
  const monthLabel = formatMonth(month);
  function closeInvoice() {
    setExpanded(null);
    setExpandedIncomplete(null);
    setInvoiceSection(null);
  }

  function returnFromInvoice() {
    if (invoiceSection) setInvoiceSection(null);
    else closeInvoice();
  }

  function selectMonth(next: string) {
    if (next < "2026-01" || next > latestMonth) return;
    if (next !== month) {
      for (const key of ["home", "invoices", "taxes"] as const) offsets.current[key] = 0;
      closeInvoice();
      setShowBreakdown(false);
      setShowIncomeBreakdown(false);
      scroll.current?.scrollTo({ y: 0, animated: false });
      onMonthChange(next);
    }
    setPanel(null);
  }

  function openObligation(key: ObligationKey, targetMonth = month) {
    if (targetMonth !== month) selectMonth(targetMonth);
    setObligation(key);
    setFromReminders(panel === "reminders");
    setPanel("obligation");
  }

  const paymentMonths = nextPayments === null ? null : upcomingPaymentMonths(nextPayments);
  function paymentCard(targetMonth: string) {
    const value = estimatesByMonth?.[targetMonth];
    if (!value) return null;
    return (
      <MonthPaymentStatus
        key={`${nip}:${targetMonth}:upcoming`}
        nip={nip}
        month={targetMonth}
        heading={`Płatności · ${formatMonth(targetMonth)}`}
        liability={paymentLiability(value)}
        estimates={{
          pit: value.pitPayablePln === undefined ? undefined : (BigInt(value.pitPayablePln) * 100n).toString(),
          vat: value.vatPayablePln === undefined ? undefined : (BigInt(value.vatPayablePln) * 100n).toString(),
          zus: value.zusPayableMinor,
        }}
        warnings={[...(value.provisional ?? []), ...(value.assumptions ?? [])]}
        missing={value.missing}
        onChanged={() => setPaymentRevision(v => v + 1)}
      />
    );
  }

  const paymentStatus = (key?: ObligationKey) => (
    <MonthPaymentStatus
      key={`${nip}:${month}:${key ?? "all"}`}
      nip={nip}
      month={month}
      liability={liability}
      estimates={paymentEstimates}
      warnings={[...(estimate.provisional ?? []), ...(estimate.assumptions ?? [])]}
      missing={estimate.missing}
      obligation={key}
      actionOnly={key === undefined}
      onChanged={() => setPaymentRevision(value => value + 1)}
    />
  );
  const syncRow = (
    <FreeListRow
      icon="cloud-download-outline"
      title={syncLabel}
      subtitle={syncing || remaining > 0 ? syncDetail : syncedAt ? `Import miesiąca: ${formatSync(syncedAt)}` : undefined}
      onPress={() => setPanel("sync")}
    />
  );
  const syncAction =
    isDemo(nip) ? null : credential === "saved" ? (
      <Button
        primary
        label={
          syncing
            ? "Synchronizacja…"
            : remaining > 0
              ? "Oczekiwanie na KSeF…"
            : syncError
              ? "Ponów synchronizację"
              : "Synchronizuj historię z KSeF"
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
  const titles: Record<Panel, string> = {
    month: "Wybierz miesiąc", sync: "Stan importu KSeF", year: "Podsumowanie roku",
    forecast: "Kalkulator B2B", reminders: "Nadchodzące zadania",
    obligation: obligationLabels[obligation], facts: "Dane miesiąca",
  };
  if (manualEditor && mode==="invoices") return (
    <ScrollView key="manual-editor" style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
{manualEditor?<ManualInvoiceEditor key={manualEditor==="new"?"new":manualEditor.id} nip={nip} month={month} existing={manualEditor==="new"?undefined:manualEditor} ksef={ledger.invoices} manual={manualRows??[]} onSaved={setManualRows} onClose={()=>setManualEditor(null)}/>:null}
    </ScrollView>
  );
  if (panel && !annualView) {
    return (
      <ScrollView key={panel} style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Button label="‹ Wróć" onPress={backFromPanel} />
        <Text accessibilityRole="header" style={styles.heading}>{titles[panel]}</Text>
        {panel === "month" ? (
          <View style={styles.card}>
            {monthsSince2026(latestMonth).reverse().map(item => (
              <Button key={item} label={formatMonth(item)} selected={item === month} onPress={() => selectMonth(item)} />
            ))}
          </View>
        ) : null}
        {panel === "sync" ? (
          <>
            <Text style={styles.monthSummary}>{monthLabel}</Text>
            <View style={[styles.notice, syncNeedsAttention ? styles.warning : styles.ready]} accessibilityLiveRegion="polite">
              <Text style={styles.title}>{syncLabel}</Text>
              <Text style={styles.muted}>{syncDetail}</Text>
              {syncError ? <Text accessibilityRole="alert" style={styles.error}>{syncError}</Text> : null}
            </View>
            <View style={styles.card}>
              <Text style={styles.title}>Dostęp do KSeF</Text>
              <Text style={styles.muted}>{credential === "saved" ? "Token zapisany na tym urządzeniu" : credential === "missing" ? "Brak zapisanego tokenu" : credential === "error" ? "Nie można odczytać dostępu" : "Sprawdzanie dostępu…"}</Text>
              {syncState?.completedAt ? <Text style={styles.muted}>Ostatnia zakończona synchronizacja historii: {formatSync(syncState.completedAt)}</Text> : null}
            </View>
            {credential === "saved" && !syncing && remaining === 0 ? (
              <>
                <Button primary label="Odśwież wybrany miesiąc" disabled={offline || !syncState} onPress={() => void sync(month)} />
                <Button label="Synchronizuj historię" disabled={offline || !syncState} onPress={() => void sync()} />
              </>
            ) : syncAction}
          </>
        ) : null}
        {panel === "forecast" ? (
          <View style={styles.card}>
            <B2bForecastPanel key={month} year={month.slice(0,4)} settings={settingsLoaded && !settingsError ? settingsForMonth(taxSettings,month) : null} />
          </View>
        ) : null}
        {panel === "reminders" ? (
          <>
            <Text style={styles.muted}>Niepotwierdzone terminy i szacunki na najbliższe 30 dni.</Text>
            {nextPayments === null ? <Text style={styles.muted}>Brak dostępnych danych płatności.</Text>
              : nextPayments.length === 0 ? <Text style={styles.muted}>Brak terminów na podstawie zapisanych danych.</Text>
              : paymentMonths?.map(paymentCard)}
            <View style={styles.card}>
              <Text style={styles.title}>Wystaw faktury sprzedaży</Text>
              <Text style={styles.muted}>Koniec miesiąca · {new Date(Number(latestMonth.slice(0,4)), Number(latestMonth.slice(5)), 0).toLocaleDateString("pl-PL")}</Text>
            </View>
            <FreeListRow icon="notifications-outline" title="Ustawienia powiadomień" subtitle="Sprawdź, co zaplanowano na urządzeniu" onPress={() => onSettings("reminders")} />
          </>
        ) : null}
        {panel === "obligation" ? (
          <>
            <Text style={styles.monthSummary}>{monthLabel}</Text>
            {paymentStatus(obligation)}
            <Button label="Sprawdź dane miesiąca" onPress={() => { setFactsFromObligation(true); setPanel("facts"); }} />
          </>
        ) : null}
        {panel === "facts" ? (
          <>
            <Text style={styles.monthSummary}>{monthLabel}</Text>
            <MonthlyTaxFactsEditor nip={nip} month={month} onSaved={() => setFactsRevision(value => value + 1)} />
          </>
        ) : null}
      </ScrollView>
    );
  }

  const invoiceDetail = mode === "invoices" && (expanded !== null || expandedIncomplete !== null);
  return (
    <View style={styles.container}>
      {loadedNip === nip && !loadError ? (
        <View
          style={[styles.container, mode !== "counterparties" && styles.hidden]}
          importantForAccessibility={mode === "counterparties" ? "auto" : "no-hide-descendants"}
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
          {!invoiceDetail && !annualView ? <View style={styles.monthRow}>
            <Button
              label="‹"
              accessibilityLabel="Poprzedni miesiąc"
              disabled={month <= "2026-01"}
              onPress={() => selectMonth(monthOffset(month, -1))}
            />
            <Pressable accessibilityRole="button" accessibilityLabel={`Wybierz miesiąc, ${monthLabel}`} style={[styles.button, styles.monthPicker]} onPress={() => setPanel("month")}>
              <Text style={styles.month}>{monthLabel}</Text>
            </Pressable>
            <Button
              label="›"
              accessibilityLabel="Następny miesiąc"
              disabled={month >= latestMonth}
              onPress={() => selectMonth(monthOffset(month, 1))}
            />
          </View> : null}
          <ScrollView
            key={invoiceDetail ? invoiceSection ?? "invoiceDetail" : annualView ? "year" : mode}
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.content}
            contentOffset={{ x: 0, y: 0 }}
            onScroll={(event) => {
              if (!invoiceDetail && !annualView) offsets.current[mode] = Math.max(0, event.nativeEvent.contentOffset.y);
            }}
            scrollEventThrottle={32}
          >
            {invoiceDetail ? <Button label={invoiceSection ? "‹ Wróć do faktury" : "‹ Wróć do faktur"} onPress={returnFromInvoice} /> : null}
            {annualView ? <Button label="‹ Wróć do pulpitu" onPress={() => setPanel(null)} /> : null}
            <View style={styles.pageHeading}>
            <Text accessibilityRole="header" style={[styles.heading, styles.rowText]}>
              {invoiceDetail ? invoiceSection === "review" ? "Ujęcie w rozliczeniu" : invoiceSection === "corrections" ? "Dokumenty korygujące" : "Faktura" : annualView ? titles.year :
                mode === "home" ? "Pulpit" : mode === "invoices" ? "Faktury" : "Podatki i składki"}
            </Text>
            {mode === "home" && !annualView ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Nadchodzące zadania" style={styles.button} onPress={() => setPanel("reminders")}>
                <Ionicons name="notifications-outline" color={c.accent} size={22} accessible={false} />
              </Pressable>
            ) : null}
            </View>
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
                {(mode === "home" || mode === "taxes") && !month.startsWith("2026-") ? (
                  <Text style={styles.review}>Szacunki podatków i składek są dostępne dla miesięcy 2026 r. Faktury nadal można przeglądać.</Text>
                ) : null}
                {mode === "home" ? (
                  <>
                    {annualView?<View style={styles.card}>
                      <Text style={styles.title}>{month.slice(0,4)} · dostępne miesiące</Text>
                      {annual?<><Text style={styles.muted}>Przychód netto · {annual.revenueCount}/{annual.rows.length} miesięcy z danymi</Text>
                      <Text style={styles.total}>{annual.revenueCount?money(annual.revenue.toString(),"zł"):"—"}</Text>
                      <View style={styles.detailDivider}/><Text style={styles.title}>Miesiące z pełnym wyliczeniem · {annual.completeCount}/{annual.rows.length}</Text><View style={styles.taxRow}><Text style={[styles.muted,styles.rowText]}>Przychód netto w tych miesiącach</Text><Text style={styles.amount}>{annual.completeCount?money(annual.completeRevenue.toString(),"zł"):"—"}</Text></View>
                      {([["Na rękę",annual.remaining],["Średnio na rękę",annual.average],["Podatki i składki",annual.taxes],["Zakupy brutto",annual.costs]] as const).map(([label,value])=><View key={label} style={styles.taxRow}>
                        <Text style={styles.muted}>{label}</Text><Text style={styles.amount}>{annual.completeCount&&value!==null?money(value.toString(),"zł"):"—"}</Text>
                      </View>)}
                      <Text style={styles.muted}>Szacunki dla miesięcy z pełnymi danymi, bez uzupełniania braków zerami.</Text>
                      <AnnualEarningsChart rows={annual.rows}/>
                      {annual.rows.map(row=><Pressable key={row.month} accessibilityRole="button" onPress={() => selectMonth(row.month)} style={[styles.taxRow, styles.touchRow]}>
                        <View style={styles.rowText}><Text style={styles.title}>{formatMonth(row.month)}</Text><Text style={styles.muted}>Przychód: {row.net===null?"Brak danych":money(row.net.toString(),"zł")}</Text></View>
                        <Text style={styles.amount}>{row.earnings?money(row.earnings.remaining.toString(),"zł"):"Niepełne"}</Text>
                      </Pressable>)}</>:<Text style={styles.muted}>Wczytywanie danych roku lub brak konfiguracji.</Text>}
                    </View>:null}
                    {!annualView ? (
                      <>
                        <View style={[styles.heroCard, earnings && earnings.remaining >= 0n && !syncNeedsAttention && styles.ready]}>
                          <Text style={styles.title}>{earnings && syncNeedsAttention ? "Ostatni zapisany szacunek" : "Szacunkowo na rękę"}</Text>
                          <Text style={earnings ? [styles.total, styles.heroAmount, earnings.remaining < 0n ? styles.error : undefined] : styles.title}>
                            {earnings ? money(earnings.remaining.toString(), "zł") : "Brak pełnego wyliczenia"}
                          </Text>
                          <Text style={styles.muted}>
                            {earnings
                              ? "Po podatkach i składkach, przed wydatkami firmowymi."
                              : !syncedAt
                                ? "Najpierw zakończ import faktur za ten miesiąc."
                                : estimate.missing[0] ?? "Sprawdź dane rozliczenia za ten miesiąc."}
                          </Text>
                        </View>
                        {!earnings ? (
                          settingsError || (settingsLoaded && !settingsForMonth(taxSettings, month)) ?
                            <Button primary label="Sprawdź konfigurację podatkową" onPress={() => onSettings("tax")} />
                          : credential === "missing" || credential === "error" ?
                            <Button primary label={credential === "missing" ? "Połącz KSeF" : "Sprawdź dostęp do KSeF"} onPress={() => onSettings("ksef")} />
                          : syncNeedsAttention ?
                            <Button primary label="Sprawdź stan importu" onPress={() => setPanel("sync")} />
                          : incomplete.length > 0 || estimate.missing.some(reason => reason.startsWith("Uzupełnij kwoty PLN") || reason.startsWith("Korekta KSeF")) ?
                            <Button primary label="Przejrzyj faktury" onPress={() => onNavigate("invoices")} />
                          : <Button primary label="Sprawdź dane miesiąca" onPress={() => { setFactsFromObligation(false); setPanel("facts"); }} />
                        ) : null}
                        {earnings ? <View style={styles.metricPair}>
<View style={[styles.card,styles.rowText]}><Text style={styles.muted}>Przychód netto</Text><Text style={styles.amount}>{summary.issuedNetPlnMinor===null?"—":money(summary.issuedNetPlnMinor,"zł")}</Text></View>
<View style={[styles.card,styles.rowText]}><Text style={styles.muted}>Podatki i ZUS</Text><Text style={styles.amount}>{total}</Text></View>
</View>:null}
{paymentMonths?.length ? <><Text style={styles.title}>Najbliższe płatności</Text>{paymentMonths.slice(0,1).map(paymentCard)}<Button label="Wszystkie terminy" onPress={()=>setPanel("reminders")}/></>:null}
                        {syncRow}
                    {manualError?<Text style={styles.error}>Nie można odczytać faktur spoza KSeF.</Text>:null}
                        <FreeListRow icon="documents-outline" title="Faktury w tym miesiącu"
                          subtitle={syncedAt || hasSourceInvoices ? `Sprzedaż: ${summary.issuedCount} · Zakupy: ${summary.receivedCount}` : "Brak potwierdzonego importu"}
                          onPress={() => onNavigate("invoices")} />
                        {earnings ? (
                          <>
                            <Button label={showIncomeBreakdown ? "Ukryj składniki szacunku" : "Jak wyliczamy kwotę na rękę?"}
                              onPress={() => setShowIncomeBreakdown(value => !value)} />
                            {showIncomeBreakdown ? <View style={styles.card}>
                              {([["Sprzedaż brutto", earnings.sales], ["VAT", earnings.vat], ["Ryczałt", earnings.pit], ["ZUS", earnings.zus]] as const).map(([label, amount]) => (
                                <View key={label} style={styles.taxRow}>
                                  <Text style={[styles.rowText, styles.muted]}>{label}</Text><Text style={styles.amount}>{money(amount.toString(), "zł")}</Text>
                                </View>
                              ))}
                            </View> : null}
                          </>
                        ) : null}
                        <FreeListRow icon="bar-chart-outline" title="Podsumowanie roku" subtitle={month.slice(0,4)} onPress={() => setPanel("year")} />
                        <FreeListRow icon="calculator-outline" title="Kalkulator B2B" subtitle="Symulacja niezależna od KSeF" onPress={() => setPanel("forecast")} />
                      </>
                    ) : null}
                  </>
                ) : null}
                {mode === "invoices" ? (
                  <>
                    {!invoiceDetail ? <>
                    {syncNeedsAttention ? syncRow : null}
                    <Button label="+ Dodaj fakturę spoza KSeF" disabled={manualRows===null} onPress={()=>setManualEditor("new")}/>
                    <TextInput accessibilityLabel="Szukaj faktur" placeholder="Numer, kontrahent, data lub kwota"
                      placeholderTextColor={c.secondary} value={invoiceSearch} onChangeText={value=>{setInvoiceSearch(value);closeInvoice();}}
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
                            closeInvoice();
                          }}
                        />
                      ))}
                    </View>
                    <View style={styles.taxRow}><Text style={[styles.muted,styles.rowText]}>Sprzedaż {summary.issuedCount} · Zakupy {summary.receivedCount}</Text><Pressable accessibilityRole="button" accessibilityLabel={newestFirst ? "Zmień kolejność, najnowsze faktury na początku" : "Zmień kolejność, najstarsze faktury na początku"} onPress={()=>setNewestFirst(v=>!v)} style={styles.button}><Text style={styles.buttonLabel}>{newestFirst?"Najnowsze":"Najstarsze"}</Text></Pressable></View>
                    </> : null}
                    {!invoiceDetail && incomplete.length > 0 ? (
                      <Text accessibilityRole="alert" style={styles.review}>
                        Faktury wymagające ręcznej weryfikacji: {incomplete.length}. Nie są uwzględnione w podatkach.
                      </Text>
                    ) : null}
                    {visibleIncomplete.filter(item => expandedIncomplete !== null
                      ? item.ksefId === expandedIncomplete : expanded === null).map(item => (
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
                    {!invoiceDetail && monthIssues.map((issue) => (
                      <Text
                        accessibilityRole="alert"
                        key={issue.ksefId}
                        style={styles.error}
                      >
                        Korekta {issue.ksefId}: {issue.reason}
                      </Text>
                    ))}
                    {!invoiceDetail && visibleInvoices.length === 0 && visibleIncomplete.length === 0 && monthIssues.length === 0 ? (
                      <Text style={styles.muted}>
                        {query || direction !== "all"
                          ? "Brak faktur dla wybranego filtra."
                          : syncedAt && !hasSourceInvoices ? "Zakończono import. KSeF nie zwrócił faktur za ten miesiąc."
                          : "Brak faktur gotowych do wyświetlenia za ten miesiąc."}
                      </Text>
                    ) : (
                      visibleInvoices.filter(item => expandedIncomplete === null &&
                        (expanded === null || (item.source === "ksef" && item.id === expanded)),
                      ).map(item => {
                        if (item.source === "manual") {
                          const invoice = item.invoice;
                          const sale = manualDirection(invoice) === "issued";
                          return (
                            <FreeListRow
                              key={`manual:${invoice.id}`}
                              icon={sale ? "arrow-up-circle-outline" : "arrow-down-circle-outline"}
                              title={`${invoice.supplier} · ${money(manualGross(invoice), "zł")}`}
                              subtitle={`${invoice.taxDate} · ${invoice.number} · ${sale ? "Sprzedaż" : "Zakup"} · ${manualMarket(invoice)} · Poza KSeF${potentialDuplicate(invoice, ledger.invoices) ? " · Możliwy duplikat" : ""}`}
                              onPress={() => setManualEditor(invoice)}
                            />
                          );
                        }
                        const invoice = item.invoice;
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
                          <View style={[styles.card,!open&&styles.compactInvoice]} key={invoice.ksefId}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ expanded: open, disabled: open }}
                              disabled={open}
                              style={styles.invoiceRow}
                              onPress={() => setExpanded(invoice.ksefId)}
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
                                {invoice.invoiceNumber ? <Text style={styles.muted} >{invoice.invoiceNumber}</Text> : null}
                                {!automatic ? (
                                  <Text style={ready ? styles.approved : styles.review}>
                                    {ready ? "Kwoty PLN dostępne" : "Sprawdź dane rozliczenia"}
                                  </Text>
                                ) : null}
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
                            {open && !invoiceSection ? (
                              <>
                                <View style={styles.detailDivider}/>
                                <Text style={styles.title}>Dokument KSeF</Text>
                                <Text selectable style={styles.muted}>{original.ksefId}</Text>
                                <Text style={styles.muted}>Data wystawienia: {original.issueDate}</Text>
                                {original.direction === "issued" && original.saleDate ? (
                                  <Text style={styles.muted}>Data sprzedaży: {original.saleDate}</Text>
                                ) : null}
                                {([["Netto", original.netMinor], ["VAT", original.vatMinor], ["Brutto", original.grossMinor]] as const).map(([label, value]) => (
                                  <View key={label} style={styles.taxRow}>
                                    <Text style={styles.muted}>{label}</Text><Text style={styles.amount}>{formatMinorUnits(value, original.currency)}</Text>
                                  </View>
                                ))}
                                {invoice.correctionCount ? <View style={styles.card}>
                                  <Text style={styles.title}>Kwoty po korektach</Text>
                                  <Text style={styles.muted}>Ostatnia korekta: {invoice.lastCorrectionDate}</Text>
                                  {invoice.direction === "issued" && invoice.saleDate && invoice.saleDate !== original.saleDate ? (
                                    <Text style={styles.muted}>Data sprzedaży po korekcie: {invoice.saleDate}</Text>
                                  ) : null}
                                  {([["Netto", invoice.netMinor], ["VAT", invoice.vatMinor], ["Brutto", invoice.grossMinor]] as const).map(([label, value]) => (
                                    <View key={label} style={styles.taxRow}>
                                      <Text style={styles.muted}>{label}</Text><Text style={styles.amount}>{formatMinorUnits(value, invoice.currency)}</Text>
                                    </View>
                                  ))}
                                </View> : null}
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
                                <FreeListRow icon="receipt-outline" title="Ujęcie w rozliczeniu" subtitle="Kwoty PLN i reguły VAT" onPress={() => setInvoiceSection("review")} />
                                <FreeListRow icon="documents-outline" title="Dokumenty korygujące" subtitle={corrections.length ? `Powiązane dokumenty: ${corrections.length}` : "Brak powiązanych korekt"} onPress={() => setInvoiceSection("corrections")} />
                              </>
                            ) : null}
                            {open && invoiceSection === "review" ? (
                              <>
                                <Text style={styles.muted}>Dane rozliczenia są zapisane osobno. Dokument KSeF zachowuje oryginalne kwoty.</Text>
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
                                ) : <Text style={styles.muted}>Ustawienia odliczenia VAT są niedostępne.</Text>}
                              </>
                            ) : null}
                            {open && invoiceSection === "corrections" ? (
                              corrections.length ? (
                                <View style={styles.card}>
                                  {corrections.map(doc => (
                                    <View key={doc.ksefId}>
                                      <Text style={styles.muted}>{doc.issueDate} · {doc.ksefId} · {formatMinorUnits(doc.grossMinor, doc.currency)}</Text>
                                      {hasCorrectionAmounts(doc) && (doc.currency !== "PLN" ||
                                        doc.correctionTiming === "3" ||
                                        doc.issueDate.slice(0, 7) !== (review?.accountingMonth ?? invoice.saleDate ?? invoice.issueDate).slice(0, 7)) ?
                                        <ExceptionalInvoiceEditor nip={nip} invoice={doc} review={invoiceReviews[doc.ksefId]}
                                          rules={supplierVatRules} onSaved={() => setFactsRevision(value => value + 1)} /> : null}
                                    </View>
                                  ))}
                                </View>
                              ) : <Text style={styles.muted}>Brak powiązanych korekt w zapisanych danych.</Text>
                            ) : null}
                          </View>
                        );
                      })
                    )}
                  </>
                ) : null}
                {mode === "invoices" && !invoiceDetail ? (
                  <>
                    {!syncNeedsAttention ? syncRow : null}
                    <FreeListRow icon="people-outline" title="Kontrahenci" onPress={() => { setPartyFocus(null); onNavigate("counterparties"); }} />
                  </>
                ) : null}
                {mode === "taxes" ? (
                  <>
                    <View style={styles.heroCard}>
                      <Text style={styles.title}>Szacunkowe podatki i składki</Text>
                      <Text style={total === "—" ? styles.title : styles.total}>{total === "—" ? "Brak pełnego wyliczenia" : total}</Text>
                      {total !== "—" && (!liability || Boolean(estimate.provisional?.length || estimate.assumptions?.length)) ? <Text style={styles.review}>Wstępny szacunek</Text> : null}
                    </View>
                    <View style={styles.card}>{obligationKeys.map((key) => {
                      const value = paymentEstimates[key];
                      const records = paymentHistory?.[month];
                      const status = !records ? "Stan płatności niedostępny"
                        : describePayment(records.marks[key], liability?.[key], records.legacy);
                      return <Pressable key={key} accessibilityRole="button" onPress={()=>openObligation(key)} style={[styles.taxRow,styles.touchRow]}><View style={styles.rowText}><Text style={styles.title}>{obligationLabels[key]}</Text><Text style={styles.muted}>{taxDeadline(month,key).toLocaleDateString("pl-PL")} · {status}</Text></View><Text style={styles.amount}>{value===undefined?"—":money(value,"zł")}</Text><Ionicons name="chevron-forward" size={16} color={c.secondary}/></Pressable>;
                    })}</View>
                    {paymentStatus()}
                    <Button label="Sprawdź dane miesiąca" onPress={() => { setFactsFromObligation(false); setPanel("facts"); }} />
                    <View style={styles.card}>
                      <Text style={styles.title}>Podpowiedzi do rozliczenia</Text>
                      <Text style={styles.muted}>Szacunki na podstawie dostępnych danych. Sprawdź z właściwym formularzem przed wysłaniem. PIT: miesięczna wpłata, nie miesięczny PIT-28.</Text>
                      {taxFormSuggestions(estimate).map(group => <View key={group.title}>
                        <Text style={styles.title}>{group.title}</Text>
                        {group.rows.map(row => <Pressable key={row.label} accessibilityRole="button"
                          accessibilityLabel={"Kopiuj "+row.label} style={styles.taxRow}
                          onPress={()=>void Clipboard.setStringAsync(copyableAmount(row.minor))}>
                          <Text style={[styles.muted,styles.rowText]}>{row.label}</Text>
                          <Text style={styles.amount}>{money(row.minor,"zł")}</Text><Ionicons name="copy-outline" size={18} color={c.secondary}/>
                        </Pressable>)}
                      </View>)}
                    </View>
                    {syncRow}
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
                          Zapisane faktury: {summary.issuedCount} sprzedaży,{" "}
                          {summary.receivedCount} zakupów
                        </Text>
                        {syncedAt &&
                        summary.issuedNetPlnMinor !== null &&
                        summary.issuedVatPlnMinor !== null ? (
                          <Text style={styles.muted}>
                            Sprzedaż (KSeF i poza KSeF): netto{" "}
                            {money(summary.issuedNetPlnMinor, "zł")} · VAT{" "}
                            {money(summary.issuedVatPlnMinor, "zł")}
                          </Text>
                        ) : null}
                        {syncedAt && summary.receivedVatPlnMinor !== null ? (
                          <Text style={styles.muted}>
                            VAT z faktur zakupu KSeF przed odliczeniami:{" "}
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
                            <Text style={styles.muted}>Przychód z faktur: {money(estimate.breakdown.ksefRevenueMinor, "zł")}</Text>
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
  monthPicker: { flex: 1 },
  monthSummary: { color: c.secondary, textTransform: "capitalize" },
  month: {
    textAlign: "center",
    color: c.text,
    fontWeight: "700",
    textTransform: "capitalize",
  },
  heading: { ...ui.type.title, color: c.text },
  metricPair: {flexDirection:"row",gap:8},
  pageHeading: { flexDirection: "row", alignItems: "center", gap: ui.space.sm },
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
  touchRow: { minHeight: 48 },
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
  compactInvoice: {paddingVertical:8,paddingHorizontal:12},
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

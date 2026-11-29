import { ExceptionalInvoiceEditor } from "./ExceptionalInvoiceEditor";
import { loadSupplierVatRules } from "./supplierVatStorage";
import type { SupplierVatRules } from "./purchaseVatRules";
import { useEffect, useRef, useState } from "react";
import { readInvoiceLedger } from "./jsonInvoiceLedger";
import { synchronizeKsefHistory } from "./synchronizeKsefHistory";
import { synchronizeKsefMonth } from "./synchronizeKsefMonth";
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { InvoiceLedger } from "./invoiceLedger";
import { summarizeKsefMonth } from "./monthlyInvoiceSummary";
import { projectEffectiveInvoices } from "./effectiveInvoices";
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
import { freeColors as c } from "./freePalette";

export function monthOffset(month: string, delta: number): string {
  const [year, number] = month.split("-").map(Number);
  if (!year || !number || number < 1 || number > 12)
    throw new Error("Invalid month");
  const date = new Date(Date.UTC(year, number - 1 + delta, 1));
  const next = date.toISOString().slice(0, 7);
  return next < "2026-01" ? "2026-01" : next;
}
type WorkspaceMode = "home" | "invoices" | "taxes";
type Props = {
  nip: string;
  mode: WorkspaceMode;
  month: string;
  latestMonth: string;
  onMonthChange: (month: string) => void;
  settingsRevision: number;
  onNavigate: (screen: WorkspaceMode) => void;
  onSettings: (section: "tax" | "ksef") => void;
};
export function LocalAccountingOverview({
  nip,
  mode,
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
  const [supplierVatRules, setSupplierVatRules] = useState<SupplierVatRules>({});
  const [settingsError, setSettingsError] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showFacts, setShowFacts] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [factsRevision, setFactsRevision] = useState(0);
  const scroll = useRef<ScrollView>(null);
  const offsets = useRef<Record<WorkspaceMode, number>>({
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
        if (live) { setTaxSettings(settings); setSupplierVatRules(rules); }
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
    if (mode !== "invoices" || expanded === null) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        setExpanded(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [mode, expanded]);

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
  const [syncError, setSyncError] = useState<string | null>(null);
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
    const months = month >= "2026-01" ? monthsSince2026(month) : [];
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
  }, [nip, month, factsRevision]);
  async function sync(selectedMonthOnly = false) {
    if (syncing) return;
    setSyncing(true);
    setSyncError(null);
    try {
      if (selectedMonthOnly) {
        setSyncProgress(`Synchronizacja miesiąca: ${month}`);
        await synchronizeKsefMonth(nip, month);
      } else {
        await synchronizeKsefHistory(nip, (current, total, target) =>
          setSyncProgress(`Synchronizacja ${current}/${total}: ${target}`),
        );
      }
      const [saved, links] = await Promise.all([
        readInvoiceLedger(nip),
        loadCorrectionLinks(nip),
      ]);
      setLedger(saved);
      setCorrectionLinks(links);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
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
      setSyncProgress(null);
      setSyncing(false);
    }
  }
  const projection = projectEffectiveInvoices(ledger.invoices, correctionLinks);
  const summary = summarizeKsefMonth(ledger, month, correctionLinks);
  const formatSync = (value: string) =>
    new Date(value).toLocaleString("pl-PL", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  const estimate: CompleteTaxEstimate =
    month >= "2026-01" &&
    factsMonth === month &&
    settingsLoaded &&
    !settingsError
      ? estimateCompleteTaxes(
          ledger,
          taxSettings,
          month,
          factsHistory,
          invoiceReviews,
          supplierVatRules,
          correctionLinks,
        )
      : {
          missing: [
            factsError
              ? "Nie można odczytać danych podatkowych miesiąca."
              : "Wczytywanie danych księgowych miesiąca",
          ],
        };
  const monthly = projection.invoices.filter((invoice) =>
    invoice.issueDate.startsWith(month),
  );
  const visible = monthly.filter(
    (invoice) => direction === "all" || invoice.direction === direction,
  );
  const money = (minor: string, currency: string) => {
    const amount = BigInt(minor);
    const absolute = amount < 0n ? -amount : amount;
    return `${amount < 0n ? "-" : ""}${(absolute / 100n).toString()},${(absolute % 100n).toString().padStart(2, "0")} ${currency}`;
  };
  const syncedAt = ledger.synchronizedMonths?.[month];
  const hasSourceInvoices = ledger.invoices.some((invoice) =>
    invoice.issueDate.startsWith(month),
  );
  const syncLabel = syncing
    ? "Synchronizacja KSeF"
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
    (syncedAt
      ? `Ostatni pełny import: ${formatSync(syncedAt)}`
      : monthly.length
        ? "Zapisane faktury są dostępne."
        : "Brak potwierdzonego wyniku importu.");
  const values = [
    [
      "PIT",
      estimate.pitPayablePln === undefined
        ? undefined
        : `${estimate.pitPayablePln} zł`,
    ],
    [
      "VAT",
      estimate.vatPayablePln === undefined
        ? undefined
        : `${estimate.vatPayablePln} zł`,
    ],
    [
      "ZUS",
      estimate.zusPayableMinor === undefined
        ? undefined
        : money(estimate.zusPayableMinor, "zł"),
    ],
  ] as const;
  const taxRows = (
    <View style={styles.card}>
      {values.map(([label, value]) => (
        <View key={label} style={styles.taxRow}>
          <View style={styles.rowText}>
            <Text style={styles.title}>{label}</Text>
            <Text style={styles.muted}>
              {value === undefined ? "Wymaga danych" : "Szacunek"}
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
            : syncError
              ? "Ponów synchronizację"
              : "Synchronizuj z KSeF"
        }
        disabled={syncing || offline}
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
  return (
    <View style={styles.container}>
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
            {mode === "home" ? (
              <>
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
                    reason.startsWith("Zatwierdź księgowanie"),
                  ) ? (
                  <Button
                    primary
                    label="Przejrzyj faktury"
                    onPress={() => onNavigate("invoices")}
                  />
                ) : (
                  <Button
                    primary
                    label={
                      estimate.missing.length
                        ? "Sprawdź dane rozliczenia"
                        : "Zobacz rozliczenie"
                    }
                    onPress={() => onNavigate("taxes")}
                  />
                )}
                <Text style={styles.title}>Szacunek za miesiąc</Text>
                {taxRows}
              </>
            ) : null}
            {mode === "invoices" ? (
              <>
                {syncAction}
                {credential === "saved" ? (
                  <Button
                    label="Odśwież wybrany miesiąc"
                    disabled={syncing || offline}
                    onPress={() => void sync(true)}
                  />
                ) : null}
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
                {projection.unresolved.map((issue) => (
                  <Text
                    accessibilityRole="alert"
                    key={issue.ksefId}
                    style={styles.error}
                  >
                    Korekta {issue.ksefId}: {issue.reason}
                  </Text>
                ))}
                {visible.length === 0 ? (
                  <Text style={styles.muted}>
                    {syncedAt
                      ? "Brak faktur dla wybranego filtra."
                      : "Brak zapisanych faktur dla tego okresu."}
                  </Text>
                ) : (
                  visible.map((invoice) => {
                    const review = invoiceReviews[invoice.ksefId];
                    const approved =
                      review &&
                      (invoice.lastDocumentKsefId === invoice.ksefId ||
                        review.approvedThroughKsefId ===
                          invoice.lastDocumentKsefId);
                    const exceptional = invoice.kind !== "standard" || invoice.currency !== "PLN";
                    const automatic = !exceptional && invoice.lastDocumentKsefId === invoice.ksefId && !review;
                    const open = expanded === invoice.ksefId;
                    return (
                      <View style={styles.card} key={invoice.ksefId}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ expanded: open }}
                          style={styles.invoiceRow}
                          onPress={() =>
                            setExpanded(open ? null : invoice.ksefId)
                          }
                        >
                          <View style={styles.rowText}>
                            <Text style={styles.title}>
                              {invoice.invoiceNumber ??
                                (invoice.direction === "issued"
                                  ? "Sprzedaż"
                                  : "Zakup")}
                            </Text>
                            <Text style={styles.muted}>
                              {invoice.issueDate}
                              {invoice.invoiceNumber
                                ? invoice.direction === "issued"
                                  ? " · Sprzedaż"
                                  : " · Zakup"
                                : ""}
                              {invoice.correctionCount ? " · Po korekcie" : ""}
                            </Text>
                            <Text style={styles.muted} numberOfLines={1}>
                              KSeF: {invoice.lastDocumentKsefId}
                            </Text>
                            <Text
                              style={approved || automatic ? styles.approved : styles.review}
                            >
                              {approved ? "Zatwierdzona" : automatic ? "Rozliczana automatycznie" : "Do weryfikacji"}
                            </Text>
                          </View>
                          <Text style={styles.amount}>
                            {money(invoice.grossMinor, invoice.currency)}
                          </Text>
                        </Pressable>
                        {open ? (
                          <>
                            {invoice.correctionCount ? (
                              <Text style={styles.muted}>
                                Ostatnia korekta: {invoice.lastCorrectionDate}
                              </Text>
                            ) : null}
                            <Text style={styles.muted}>
                              Netto: {money(invoice.netMinor, invoice.currency)}{" "}
                              · VAT: {money(invoice.vatMinor, invoice.currency)}
                            </Text>
                            {settingsLoaded && !settingsError ? (exceptional ? (
                              <ExceptionalInvoiceEditor nip={nip} invoice={invoice} review={review}
                                rules={supplierVatRules} onSaved={() => setFactsRevision(value => value + 1)} />
                            ) : (
                              <InvoiceReviewEditor nip={nip} invoice={invoice} review={review}
                                supplierRules={supplierVatRules} onSaved={() => setFactsRevision(value => value + 1)} />
                            )) : <Text style={styles.muted}>Ustawienia odliczenia VAT są jeszcze niedostępne.</Text>}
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
                <MonthPaymentStatus key={`${nip}:${month}`} nip={nip} month={month} currentMonth={latestMonth} />
                {settingsError ? (
                  <Text accessibilityRole="alert" style={styles.error}>
                    Nie można odczytać ustawień podatkowych.
                  </Text>
                ) : null}
                {estimate.missing.map((reason) => (
                  <Text key={reason} style={styles.review}>
                    • {reason}
                  </Text>
                ))}
                <Button
                  label={
                    showBreakdown ? "Ukryj podsumowanie" : "Pokaż podsumowanie"
                  }
                  onPress={() => setShowBreakdown((value) => !value)}
                />
                {showBreakdown ? (
                  <View style={styles.card}>
                    <Text style={styles.muted}>
                      KSeF: {summary.issuedCount} sprzedaży,{" "}
                      {summary.receivedCount} zakupów
                    </Text>
                    {estimate.vatCarryForwardPln !== undefined ? (
                      <Text style={styles.muted}>
                        VAT do przeniesienia: {estimate.vatCarryForwardPln} zł
                      </Text>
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
  heading: { fontSize: 26, fontWeight: "700", color: c.text },
  title: { fontSize: 16, fontWeight: "700", color: c.text },
  muted: { color: c.secondary, lineHeight: 20 },
  notice: {
    gap: 4,
    borderRadius: 16,
    padding: 14,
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

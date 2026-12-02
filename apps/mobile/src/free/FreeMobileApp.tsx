import { SupplierVatRulesEditor } from "./SupplierVatRulesEditor";
import { changeCompany } from "./companyWrites";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { MonthEndReminderSettings, reconcileMonthEndReminders } from "./MonthEndReminderSettings";
import {
  ActivityIndicator,
  AppState,
  Alert,
  BackHandler,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView, SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import type { VatCompany } from "./nip";
import { lookupCompanyByNip, validNip } from "./nip";
import {
  loadCompany,
  removeCompany,
  saveCompany,
  type LocalCompany,
} from "./localCompany";
import { deleteKsefToken } from "./ksefCredentials";
import { KsefSetup } from "./KsefSetup";
import {
  LocalAccountingOverview,
  type WorkspaceMode,
} from "./LocalAccountingOverview";
import { deleteInvoiceLedger } from "./jsonInvoiceLedger";
import { TaxSettingsWizard } from "./TaxSettingsWizard";
import { loadTaxSettings } from "./taxSettings";
import { freeColors as c } from "./freePalette";
import { freeUi as ui } from "./freeUi";
import { FreeListRow, type FreeIcon } from "./FreeListRow";
import { appEdgesForNavigation } from "../navigation/safeAreaLayout";

type Screen = WorkspaceMode | "settings";
type SettingsSection = "company" | "tax" | "ksef" | "suppliers" | "data" | "reminders";
const wizardSteps = ["welcome", "company", "tax", "ksef", "ready"] as const;
type WizardStep = (typeof wizardSteps)[number];
const tabs = [
  ["home", "Pulpit", "grid-outline"],
  ["invoices", "Faktury", "documents-outline"],
  ["taxes", "Podatki", "calculator-outline"],
  ["settings", "Ustawienia", "settings-outline"],
] as const satisfies readonly (readonly [Screen, string, FreeIcon])[];

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function FreeMobileApp() {
  return (
    <SafeAreaProvider>
      <FreeContent />
    </SafeAreaProvider>
  );
}

function FreeContent() {
  const [company, setCompany] = useState<LocalCompany | null>(null);
  const [candidate, setCandidate] = useState<VatCompany | null>(null);
  const [nip, setNip] = useState("");
  const [screen, setScreen] = useState<Screen>("home");
  const [workspace, setWorkspace] = useState<WorkspaceMode>("home");
  const [month, setMonth] = useState(currentMonth);
  const [section, setSection] = useState<SettingsSection | null>(null);
  const [supplier, setSupplier] = useState<string | null>(null);
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [wizard, setWizard] = useState<WizardStep | null>("welcome");
  const [hasToken, setHasToken] = useState(false);
  const [firstSync, setFirstSync] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reminderNip = company && !wizard ? company.nip : null;
  useEffect(() => {
    if (loading) return;
    const reconcile = () => { void reconcileMonthEndReminders(reminderNip).catch(() => undefined); };
    reconcile();
    const subscription = AppState.addEventListener("change", state => { if (state === "active") reconcile(); });
    return () => subscription.remove();
  }, [loading, reminderNip]);

  function navigate(target: Screen) {
    if (screen === "settings" && target !== "settings")
      setSettingsRevision((value) => value + 1);
    if (target !== "settings") setWorkspace(target);
    setScreen(target);
    setSection(null);
    setSupplier(null);
    setError(null);
  }

  function openSettings(target: SettingsSection, supplierNip?: string) {
    setSupplier(supplierNip ?? null);
    setSection(target);
    setScreen("settings");
    setError(null);
  }

  function moveWizard(target: WizardStep) {
    setError(null);
    setWizard(target);
  }

  useEffect(() => {
    if (!wizard && screen !== "settings") return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (busy || loading) return true;
        if (wizard) {
          const previous = wizardSteps[wizardSteps.indexOf(wizard) - 1];
          if (!previous) return false;
          setError(null);
          setWizard(previous);
        } else if (screen === "settings" && section && !supplier) {
          setSection(null);
        } else if (screen === "settings") {
          setSettingsRevision((value) => value + 1);
          setScreen(workspace);
          setSection(null);
          setSupplier(null);
        } else {
          return false;
        }
        setError(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [busy, loading, screen, section, supplier, wizard, workspace]);

  useEffect(() => {
    let live = true;
    loadCompany()
      .then(async (saved) => {
        if (!live || !saved) return;
        setCompany(saved);
        setNip(saved.nip);
        if (!saved.onboardingPending) {
          setWizard(null);
          return;
        }
        setWizard("tax");
        const settings = await loadTaxSettings(saved.nip);
        if (live && settings.length) setWizard("ksef");
      })
      .catch((reason: unknown) => {
        if (live)
          setError(
            reason instanceof Error
              ? reason.message
              : "Nie można wczytać danych firmy.",
          );
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);

  async function search() {
    setError(null);
    setCandidate(null);
    setBusy(true);
    try {
      setCandidate(await lookupCompanyByNip(nip));
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Nie udało się pobrać danych.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!candidate || busy) return;
    setBusy(true);
    setError(null);
    try {
      const next: LocalCompany = wizard
        ? { ...candidate, onboardingPending: true }
        : candidate;
      await changeCompany(async () => {
        if (company && company.nip !== candidate.nip) {
          // Remove the old company credential before changing the active identity.
          await deleteKsefToken();
        }
        await saveCompany(next);
      });
      if (candidate.nip !== company?.nip) setMonth(currentMonth());
      setScreen("home");
      setWorkspace("home");
      setSection(null);
      setSettingsRevision((value) => value + 1);
      setCompany(next);
      setCandidate(null);
      setNip(candidate.nip);
      if (wizard) moveWizard("tax");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Nie można zapisać firmy.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function finish(sync: boolean) {
    if (!company || busy) return;
    setBusy(true);
    setError(null);
    try {
      const completed = { ...company };
      delete completed.onboardingPending;
      await changeCompany(async () => {
        if ((await loadCompany())?.nip !== company.nip)
          throw new Error("Active company changed");
        await saveCompany(completed);
      });
      setCompany(completed);
      setFirstSync(sync);
      navigate(sync ? "invoices" : "home");
      setWizard(null);
    } catch {
      setError("Nie udało się zakończyć konfiguracji. Spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  function erase() {
    Alert.alert(
      "Usuń dane firmy?",
      "Spowoduje to usunięcie lokalnego profilu firmy, tokenu KSeF i zapisanych faktur tej firmy.",
      [
        { text: "Anuluj", style: "cancel" },
        {
          text: "Usuń",
          style: "destructive",
          onPress: () => {
            void changeCompany(async () => {
              if ((await loadCompany())?.nip !== company?.nip)
                throw new Error("Active company changed");
              await deleteKsefToken();
              if (company) await deleteInvoiceLedger(company.nip);
              await removeCompany();
            })
              .then(() => {
                setCompany(null);
                setCandidate(null);
                setNip("");
                setError(null);
                setWizard("welcome");
                setFirstSync(false);
                navigate("home");
              })
              .catch(() => setError("Nie udało się usunąć danych."));
          },
        },
      ],
    );
  }

  const tabsVisible = Boolean(company && !loading && !wizard);
  return (
    <SafeAreaView
      style={styles.root}
      edges={[
        ...appEdgesForNavigation(tabsVisible ? "visible-tabs" : "hidden-tabs"),
        "left",
        "right",
      ]}
    >
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.brandMark} accessible={false}>
          <Text style={styles.brandLetter}>R</Text>
        </View>
        <View style={styles.headerCopy}>
          <Text style={styles.brand}>Ryczałt IT</Text>
          {company ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {company.name}
            </Text>
          ) : null}
        </View>
      </View>
      {company && !loading && !wizard ? (
        <View
          style={[styles.workspace, screen === "settings" && styles.hidden]}
          importantForAccessibility={
            screen === "settings" ? "no-hide-descendants" : "auto"
          }
        >
          <LocalAccountingOverview
            key={company.nip}
            nip={company.nip}
            mode={workspace}
            active={screen !== "settings"}
            startSync={firstSync}
            onSyncStarted={() => setFirstSync(false)}
            month={month}
            onMonthChange={setMonth}
            latestMonth={currentMonth()}
            settingsRevision={settingsRevision}
            onNavigate={navigate}
            onSettings={openSettings}
          />
        </View>
      ) : null}
      {loading || wizard || !company || screen === "settings" ? (
        <ScrollView
          key={wizard ?? section ?? "settings"}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          {loading ? <ActivityIndicator color={c.accent} /> : null}
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          {!loading && wizard ? (
            <>
              <View
                accessibilityRole="progressbar"
                accessibilityLabel="Konfiguracja"
                accessibilityValue={{
                  min: 0,
                  max: wizardSteps.length,
                  now: wizardSteps.indexOf(wizard) + 1,
                }}
                style={styles.progress}
              >
                {wizardSteps.map((step, index) => (
                  <View
                    key={step}
                    style={[
                      styles.progressStep,
                      index <= wizardSteps.indexOf(wizard) &&
                        styles.progressCurrent,
                    ]}
                  />
                ))}
              </View>
              <View style={styles.wizardCaption}>
                <Text style={styles.groupLabel}>Krok {wizardSteps.indexOf(wizard) + 1} z {wizardSteps.length}</Text>
                <Text style={styles.wizardPrivacy}>Dane na urządzeniu</Text>
              </View>
              {wizard !== "welcome" ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={styles.link}
                  onPress={() => {
                    const previous =
                      wizardSteps[wizardSteps.indexOf(wizard) - 1];
                    if (previous) moveWizard(previous);
                  }}
                >
                  <Text style={styles.back}>‹ Wstecz</Text>
                </Pressable>
              ) : null}
              {wizard === "welcome" ? (
                <>
                  <Text accessibilityRole="header" style={styles.welcome}>
                    Witaj w Ryczałt IT
                  </Text>
                  <Text style={styles.muted}>
                    Faktury KSeF i miesięczne rozliczenia Twojej firmy na jednym
                    urządzeniu.
                  </Text>
                  <View style={styles.card}>
                    <Ionicons
                      name="phone-portrait-outline"
                      size={24}
                      color={c.accent}
                      accessible={false}
                    />
                    <Text style={styles.heading}>Dane na urządzeniu</Text>
                    <Text style={styles.muted}>
                      Tryb samodzielny działa bez konta Ryczałt IT. Internet
                      jest potrzebny do pobrania danych firmy i faktur KSeF.
                    </Text>
                  </View>
                  <Action
                    label="Zacznij konfigurację"
                    onPress={() => moveWizard("company")}
                  />
                </>
              ) : null}
              {wizard === "tax" && company ? (
                <>
                  <Text accessibilityRole="header" style={styles.welcome}>
                    Ustaw podatki
                  </Text>
                  <TaxSettingsWizard
                    nip={company.nip}
                    onSaved={() =>
                      setWizard((current) =>
                        current === "tax" ? "ksef" : current,
                      )
                    }
                  />
                </>
              ) : null}
              {wizard === "ksef" && company ? (
                <>
                  <Text accessibilityRole="header" style={styles.welcome}>
                    Połącz KSeF
                  </Text>
                  <KsefSetup
                    nip={company.nip}
                    onContinue={(saved) => {
                      setHasToken(saved);
                      moveWizard("ready");
                    }}
                  />
                </>
              ) : null}
              {wizard === "ready" && company ? (
                <>
                  <Text accessibilityRole="header" style={styles.welcome}>
                    Firma jest gotowa
                  </Text>
                  <View style={styles.card}>
                    <CompanyDetails company={company} />
                  </View>
                  <Text style={styles.muted}>
                    {hasToken
                      ? "Pobierz faktury, aby przygotować pierwsze rozliczenie."
                      : "Możesz połączyć KSeF później w ustawieniach."}
                  </Text>
                  {hasToken ? (
                    <Action
                      label="Pobierz pierwsze faktury"
                      disabled={busy}
                      onPress={() => void finish(true)}
                    />
                  ) : null}
                  <Action
                    label="Przejdź do pulpitu"
                    secondary={hasToken}
                    disabled={busy}
                    onPress={() => void finish(false)}
                  />
                </>
              ) : null}
            </>
          ) : null}
          {!wizard && company && screen === "settings" && !section ? (
            <>
              <Text accessibilityRole="header" style={styles.heading}>
                Ustawienia
              </Text>
              <Text style={styles.groupLabel}>Firma i podatki</Text>
              <View style={styles.settingsGroup}>
              <FreeListRow
                icon="business-outline"
                title="Dane firmy"
                subtitle={`NIP ${company.nip}`}
                onPress={() => openSettings("company")}
              />
              <FreeListRow
                icon="options-outline"
                title="Konfiguracja podatkowa"
                subtitle="Ryczałt, VAT i składki ZUS"
                onPress={() => openSettings("tax")}
              />
              </View>
              <Text style={styles.groupLabel}>Faktury i integracje</Text>
              <View style={styles.settingsGroup}>
              <FreeListRow
                icon="key-outline"
                title="Połączenie z KSeF"
                subtitle="Token i sprawdzenie połączenia"
                onPress={() => openSettings("ksef")}
              />
              <FreeListRow
                icon="receipt-outline"
                title="Reguły VAT dostawców"
                subtitle="Zasady odliczenia VAT"
                onPress={() => openSettings("suppliers")}
              />
              </View>
              <Text style={styles.groupLabel}>Aplikacja i prywatność</Text>
              <View style={styles.settingsGroup}>
              <FreeListRow
                icon="notifications-outline"
                title="Przypomnienia"
                subtitle="Faktury i terminy podatkowe"
                onPress={() => openSettings("reminders")}
              />
              <FreeListRow
                icon="shield-checkmark-outline"
                title="Dane lokalne i źródła"
                onPress={() => openSettings("data")}
              />
              </View>
            </>
          ) : null}
          {!wizard && company && section ? (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                supplier ? navigate("counterparties") : setSection(null)
              }
              style={styles.link}
            >
              <Text style={styles.back}>
                {supplier ? "‹ Kontrahenci" : "‹ Ustawienia"}
              </Text>
            </Pressable>
          ) : null}
          {!loading &&
          (wizard === "company" || (!wizard && section === "company")) ? (
            <>
              <Text style={styles.heading}>Twoja firma</Text>
              <Text style={styles.muted}>
                Wpisz NIP, aby pobrać dane z oficjalnego Wykazu podatników VAT
                Ministerstwa Finansów. Nie jest to logowanie ani potwierdzenie
                uprawnień do firmy.
              </Text>
              <Text style={styles.label}>NIP</Text>
              <TextInput
                accessibilityLabel="NIP"
                style={styles.input}
                keyboardType="number-pad"
                maxLength={13}
                value={nip}
                onChangeText={(value) => {
                  setNip(value);
                  setCandidate(null);
                  setError(null);
                }}
                placeholder="1234567890"
                placeholderTextColor={c.secondary}
                editable={!busy}
              />
              <Action
                label={busy ? "Pobieranie…" : "Pobierz dane firmy"}
                disabled={busy || !validNip(nip)}
                onPress={() => void search()}
              />
              {candidate ? (
                <View style={styles.card}>
                  <Text style={styles.heading}>Potwierdź dane</Text>
                  <CompanyDetails company={candidate} />
                  <Action
                    label={
                      wizard ? "Potwierdź firmę" : "Zapisz firmę na urządzeniu"
                    }
                    disabled={busy}
                    onPress={() => void confirm()}
                  />
                </View>
              ) : null}
              {company ? (
                <View style={styles.card}>
                  <Text style={styles.heading}>Zapisana firma</Text>
                  <CompanyDetails company={company} />
                  {wizard ? (
                    <Action
                      label="Użyj zapisanej firmy"
                      secondary
                      disabled={busy}
                      onPress={() => moveWizard("tax")}
                    />
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      onPress={erase}
                      style={styles.link}
                    >
                      <Text style={styles.danger}>Usuń lokalny profil</Text>
                    </Pressable>
                  )}
                </View>
              ) : null}
            </>
          ) : null}
          {!wizard && company && section === "reminders" ? (
            <MonthEndReminderSettings key={company.nip} nip={company.nip} />
          ) : null}
          {!wizard && company && section === "tax" ? (
            <TaxSettingsWizard nip={company.nip} />
          ) : null}
          {!wizard && company && section === "suppliers" ? (
            <SupplierVatRulesEditor
              nip={company.nip}
              onlySupplier={supplier ?? undefined}
            />
          ) : null}
          {!wizard && company && section === "ksef" ? (
            <KsefSetup nip={company.nip} />
          ) : null}
          {!wizard && section === "data" ? (
            <>
              <Text accessibilityRole="header" style={styles.heading}>
                Dane lokalne i źródła
              </Text>
              <Text style={styles.muted}>
                Profil firmy, faktury i rozliczenia są zapisane na urządzeniu.
                Token KSeF jest przechowywany w bezpiecznej pamięci.
              </Text>
              <Text style={styles.muted}>
                Ryczałt IT jest niezależną aplikacją. Nie reprezentuje
                Ministerstwa Finansów ani innego organu administracji
                publicznej.
              </Text>
              {(
                [
                  [
                    "Wykaz podatników VAT",
                    "https://www.gov.pl/web/kas/wykaz-podatnikow-vat",
                  ],
                  ["Krajowy System e-Faktur", "https://ksef.podatki.gov.pl/"],
                ] as const
              ).map(([title, url]) => (
                <FreeListRow
                  key={url}
                  icon="open-outline"
                  title={title}
                  onPress={() => {
                    void Linking.openURL(url).catch(() =>
                      setError("Nie udało się otworzyć odnośnika."),
                    );
                  }}
                />
              ))}
            </>
          ) : null}
        </ScrollView>
      ) : null}
      {tabsVisible ? (
        <SafeAreaView edges={["bottom"]} style={styles.tabBar}>
          <View style={styles.tabs}>
            {tabs.map(([key, label, icon]) => (
              <Tab
                key={key}
                label={label}
                icon={icon}
                selected={screen === key}
                onPress={() => navigate(key)}
              />
            ))}
          </View>
        </SafeAreaView>
      ) : null}
    </SafeAreaView>
  );
}

function Tab({
  label,
  icon,
  selected,
  onPress,
}: {
  label: string;
  icon: FreeIcon;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={styles.tab}
    >
      <View style={[styles.tabIcon, selected && styles.tabActive]}>
      <Ionicons
        name={icon}
        size={23}
        color={selected ? c.accent : c.secondary}
        accessible={false}
      />
      </View>
      <Text style={[styles.tabText, selected && styles.tabTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}
function Action({
  label,
  disabled,
  onPress,
  secondary,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.button,
        secondary && styles.secondaryButton,
        disabled && styles.disabled,
      ]}
    >
      <Text style={secondary ? styles.back : styles.buttonText}>{label}</Text>
    </Pressable>
  );
}
function CompanyDetails({ company }: { company: VatCompany }) {
  return (
    <View style={styles.details}>
      <Text style={styles.companyName}>{company.name}</Text>
      <Text>NIP: {company.nip}</Text>
      {company.regon ? <Text>REGON: {company.regon}</Text> : null}
      <Text>Status VAT: {company.statusVat ?? "brak danych"}</Text>
      {company.workingAddress || company.residenceAddress ? (
        <Text>Adres: {company.workingAddress ?? company.residenceAddress}</Text>
      ) : null}
      <Text style={styles.muted}>
        Źródło: Wykaz podatników VAT •{" "}
        {new Date(company.retrievedAt).toLocaleDateString("pl-PL")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  headerCopy: { flex: 1 },
  wizardCaption: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: ui.space.sm },
  wizardPrivacy: { fontSize: 12, color: c.secondary },
  settingsGroup: { gap: ui.space.xs },
  groupLabel: { fontSize: 13, fontWeight: "700", color: c.secondary, marginTop: ui.space.sm },
  brandMark: {
    width: 38,
    height: 38,
    backgroundColor: c.accent,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  brandLetter: { color: c.onAccent, fontSize: 21, fontWeight: "800" },
  brand: { fontSize: 18, fontWeight: "800", color: c.text },
  subtitle: { fontSize: 12, color: c.secondary },
  workspace: { flex: 1 },
  hidden: { display: "none" },
  back: { color: c.accent, fontWeight: "600" },
  tabs: {
    flexDirection: "row",
  },
  tabBar: {
    backgroundColor: c.surface,
    borderTopColor: c.border,
    borderTopWidth: 1,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    minHeight: 60,
    gap: 3,
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 1,
  },
  tabIcon: { width: 52, height: 32, borderRadius: ui.radius.pill, alignItems: "center", justifyContent: "center" },
  tabActive: { backgroundColor: c.accentSoft },
  tabText: {
    textAlign: "center",
    fontSize: 11,
    fontWeight: "600",
    color: c.secondary,
  },
  tabTextActive: { color: c.accent },
  content: { padding: ui.space.lg, gap: ui.space.md, paddingBottom: 48 },
  heading: { ...ui.type.section, color: c.text, marginBottom: ui.space.sm },
  muted: { color: c.secondary, lineHeight: 21, fontSize: 14 },
  welcome: { ...ui.type.title, color: c.text },
  progress: { flexDirection: "row", gap: 6, marginTop: 6 },
  progressStep: {
    flex: 1,
    height: 4,
    borderRadius: 4,
    backgroundColor: c.border,
  },
  progressCurrent: { backgroundColor: c.accent },
  label: { fontWeight: "600", color: c.text },
  input: {
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 18,
  },
  button: {
    backgroundColor: c.accent,
    borderRadius: 12,
    padding: ui.space.md,
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    marginTop: ui.space.sm,
  },
  disabled: { opacity: 0.45 },
  secondaryButton: { backgroundColor: c.accentSoft },
  buttonText: { color: c.onAccent, fontWeight: "700" },
  card: {
    backgroundColor: c.surface,
    borderRadius: ui.radius.card,
    padding: ui.space.lg,
    marginTop: 8,
    borderColor: c.border,
    borderWidth: 1,
  },
  details: { gap: 8 },
  companyName: { fontWeight: "700", fontSize: 17, marginBottom: 4 },
  error: {
    color: c.danger,
    fontWeight: "600",
    padding: 10,
    backgroundColor: c.dangerSoft,
    borderRadius: 8,
  },
  danger: { color: c.danger, fontWeight: "600" },
  link: { paddingVertical: 14, marginTop: 6 },
});

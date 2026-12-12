import { isDemo } from "./demoProfile";
import { startDemo } from "./demoStorage";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { SupplierVatRulesEditor } from "./SupplierVatRulesEditor";
import { PortableBackupPanel } from "./PortableBackupPanel";
import { changeCompany } from "./companyWrites";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useEffectEvent, useState } from "react";
import { MonthEndReminderSettings, reconcileMonthEndReminders } from "./MonthEndReminderSettings";
import {
  AppState,
  Alert,
  BackHandler,
  Linking,
  Platform,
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
import { MONTH_END_REMINDER_KIND, reminderRoute } from "./monthEndReminderDates";
import type { ObligationKey } from "./monthlyPaymentStatus";
import { deleteInvoiceLedger } from "./jsonInvoiceLedger";
import { TaxSettingsWizard } from "./TaxSettingsWizard";
import { loadTaxSettings } from "./taxSettings";
import { freeColors as c } from "./freePalette";
import { freeUi as ui } from "./freeUi";
import { FreeListRow, type FreeIcon } from "./FreeListRow";
import { LoadingState } from "../components/LoadingState";
import { appEdgesForNavigation } from "../navigation/safeAreaLayout";

type Screen = WorkspaceMode | "settings";
type SettingsSection = "company" | "tax" | "ksef" | "suppliers" | "data" | "reminders" | "help" | "privacy";
const workspacePreference = "ryczalt-it:workspace-view";
const privacyPolicyUrl = "https://ryczalt-it.smart-box.workers.dev/privacy/";
type PersistedTab = "home" | "invoices" | "taxes";
function restoredWorkspace(raw: string | null, latest: string): { month: string; tab: PersistedTab } {
  const result: { month: string; tab: PersistedTab } = { month: latest, tab: "home" };
  if (!raw) return result;
  const [period, tab] = raw.split("|");
  if (period && /^\d{4}-(0[1-9]|1[0-2])$/.test(period) && period >= "2026-01" && period <= latest) result.month = period;
  if (tab === "home" || tab === "invoices" || tab === "taxes") result.tab = tab;
  return result;
}

const wizardSteps = ["company", "tax", "ksef"] as const;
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
  const [settingsFromWorkspace, setSettingsFromWorkspace] = useState(false);
  const [helpFromPrivacy, setHelpFromPrivacy] = useState(false);
  const [notificationObligation, setNotificationObligation] = useState<ObligationKey | null>(null);
  const [backupRevision,setBackupRevision]=useState(0);
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [wizard, setWizard] = useState<WizardStep | null>("company");
  const [firstSync, setFirstSync] = useState(false);
  const [refreshRequest,setRefreshRequest]=useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const demo = isDemo(company?.nip);
  const reminderNip = company && !wizard && !demo ? company.nip : null;
  const openNotification = useEffectEvent((notification: Notifications.NotificationResponse | null, owner: string) => {
    if (notification?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const request = notification.notification.request;
    if (request.content.data?.kind !== MONTH_END_REMINDER_KIND) return;
    const route = reminderRoute(request.identifier, owner, currentMonth());
    Notifications.clearLastNotificationResponse();
    if (!route) return;
    setMonth(route.month);
    setNotificationObligation(route.obligation);
    navigate(route.obligation ? "taxes" : "home");
  });
  useEffect(() => {
    if (Platform.OS !== "android" || !reminderNip || loading) return;
    const subscription = Notifications.addNotificationResponseReceivedListener(response => openNotification(response, reminderNip));
    openNotification(Notifications.getLastNotificationResponse(), reminderNip);
    return () => subscription.remove();
  }, [reminderNip, loading]);

  useEffect(() => {
    if (loading || !reminderNip) return;
    const tab = workspace === "counterparties" ? "invoices" : workspace;
    void AsyncStorage.setItem(workspacePreference, `${month}|${tab}`).catch(() => undefined);
  }, [loading, reminderNip, month, workspace]);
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
    setSettingsFromWorkspace(false);
    setHelpFromPrivacy(false);
    setError(null);
  }

  function openSettings(target: SettingsSection, supplierNip?: string) {
    if (demo && ["company", "ksef", "reminders"].includes(target)) return;
    setSupplier(supplierNip ?? null);
    setSettingsFromWorkspace(screen !== "settings");
    setHelpFromPrivacy(false);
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
        } else if (screen === "settings" && (section === "help" && helpFromPrivacy || section === "privacy")) {
          setSection("data");
          setHelpFromPrivacy(false);
        } else if (screen === "settings" && section && !settingsFromWorkspace) {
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
  }, [busy, helpFromPrivacy, loading, screen, section, settingsFromWorkspace, wizard, workspace]);

  useEffect(() => {
    let live = true;
    loadCompany()
      .then(async (saved) => {
        if (!live || !saved) return;
        setCompany(saved);
        setNip(saved.nip);
        if (!saved.onboardingPending) {
          const prefs = restoredWorkspace(await AsyncStorage.getItem(workspacePreference).catch(() => null), currentMonth());
          if (!live) return;
          setMonth(prefs.month);
          setWorkspace(prefs.tab);
          setScreen(prefs.tab);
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

  async function enterDemo() {
    if (busy || company) return;
    setBusy(true); setError(null);
    try {
      const profile = await startDemo(currentMonth());
      setCompany(profile); setNip(profile.nip); setCandidate(null); setFirstSync(false);
      setMonth(currentMonth()); navigate("home"); setWizard(null);
    } catch { setError("Nie można uruchomić demo. Spróbuj ponownie."); }
    finally { setBusy(false); }
  }

  function openPrivacyPolicy() {
    void Linking.openURL(privacyPolicyUrl).catch(() =>
      setError("Nie udało się otworzyć polityki prywatności."),
    );
  }

  async function search() {
    if (demo || busy || !validNip(nip)) return;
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

  const autoLookup = useEffectEvent(() => { if (!candidate && !error && company?.nip !== nip) void search(); });
  useEffect(() => {
    if (loading || wizard !== "company" || !validNip(nip)) return;
    const timer = setTimeout(() => autoLookup(), 450);
    return () => clearTimeout(timer);
  }, [loading, wizard, nip]);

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
      navigate("home");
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
      "Usunie lokalny profil firmy, zapisane faktury tej firmy i token na tym urządzeniu. Dokumenty w KSeF pozostaną dostępne.",
      [
        { text: "Anuluj", style: "cancel" },
        {
          text: "Usuń",
          style: "destructive",
          onPress: () => {
            void changeCompany(async () => {
              if ((await loadCompany())?.nip !== company?.nip)
                throw new Error("Active company changed");
              if (!demo) await deleteKsefToken();
              if (company) await deleteInvoiceLedger(company.nip);
              await removeCompany();
            })
              .then(() => {
                setCompany(null);
                setCandidate(null);
                setNip("");
                setError(null);
                setWizard("company");
                setFirstSync(false);
                setMonth(currentMonth());
                void AsyncStorage.removeItem(workspacePreference).catch(() => undefined);
                navigate("home");
              })
              .catch(() => setError("Nie udało się usunąć danych."));
          },
        },
      ],
    );
  }

  if (loading) return (
    <SafeAreaView style={styles.root} edges={[...appEdgesForNavigation("hidden-tabs"), "left", "right"]}>
      <StatusBar style="dark" />
      <LoadingState state="loading" color={c.accent} textColor={c.secondary} />
    </SafeAreaView>
  );
  const tabsVisible = Boolean(company && !wizard);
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
        {tabsVisible && !demo && screen !== "settings" ? <Pressable accessibilityRole="button" accessibilityLabel="Odśwież faktury KSeF" onPress={()=>setRefreshRequest(v=>v+1)} style={styles.refreshButton}><Ionicons name="refresh-outline" size={24} color={c.accent}/></Pressable>:null}
      </View>
      {company && !loading && !wizard ? (
        <View
          style={[styles.workspace, screen === "settings" && styles.hidden]}
          importantForAccessibility={
            screen === "settings" ? "no-hide-descendants" : "auto"
          }
        >
          <LocalAccountingOverview
            key={company.nip+":"+backupRevision}
            nip={company.nip}
            mode={workspace}
            active={screen !== "settings"}
            startSync={firstSync}
            refreshRequest={refreshRequest}
            notificationObligation={notificationObligation}
            onNotificationOpened={() => setNotificationObligation(null)}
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
              {wizard !== "company" ? (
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
                    onContinue={(verified) => void finish(verified)}
                    completing={busy}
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
              {demo ? <Action label="Zakończ demo / usuń dane przykładowe" onPress={erase} secondary /> : null}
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
              <FreeListRow icon="people-outline" title="Kontrahenci" subtitle="Klienci i dostawcy" onPress={()=>navigate("counterparties")} />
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
                title="Dane lokalne i prywatność"
                onPress={() => openSettings("data")}
              />
              <FreeListRow icon="help-circle-outline" title="Pomoc i źródła" onPress={() => openSettings("help")} />
              </View>
            </>
          ) : null}
          {!wizard && company && section ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if ((section === "help" && helpFromPrivacy || section === "privacy")) {
                  setHelpFromPrivacy(false);
                  setSection("data");
                } else if (settingsFromWorkspace) navigate(workspace);
                else setSection(null);
              }}
              style={styles.link}
            >
              <Text style={styles.back}>
                {(section === "help" && helpFromPrivacy || section === "privacy") ? "‹ Dane lokalne" : settingsFromWorkspace ? "‹ Wróć" : "‹ Ustawienia"}
              </Text>
            </Pressable>
          ) : null}
          {!loading &&
          (wizard === "company" || (!wizard && section === "company")) ? (
            <>
              <Text accessibilityRole="header" style={styles.heading}>{wizard ? "Dodaj firmę" : "Dane firmy"}</Text>
              <Text style={styles.muted}>
                Wpisz NIP, aby pobrać dane z oficjalnego Wykazu podatników VAT
                Ministerstwa Finansów. W trakcie pierwszej konfiguracji poprawny
                NIP i data zapytania są wysyłane automatycznie. Nie jest to
                logowanie ani potwierdzenie uprawnień do firmy.
              </Text>
              <FreeListRow
                icon="open-outline"
                title="Polityka prywatności"
                onPress={openPrivacyPolicy}
              />
              {wizard === "company" && !company ? <Action label="Wypróbuj demo — bez NIP i KSeF" secondary disabled={busy} onPress={() => void enterDemo()} /> : null}
              <Text style={styles.label}>NIP</Text>
              <TextInput
                accessibilityLabel="NIP"
                style={styles.input}
                keyboardType="number-pad"
                maxLength={13}
                value={nip}
                onChangeText={(value) => {
                  setNip(value.replace(/[^0-9]/g, "").slice(0, 10));
                  setCandidate(null);
                  setError(null);
                }}
                placeholder="1234567890"
                placeholderTextColor={c.secondary}
                editable={!busy}
              />
              {nip.length === 10 && !validNip(nip) ? <Text accessibilityRole="alert" style={styles.muted}>Nieprawidłowy NIP — sprawdź cyfry.</Text> : nip.length > 0 && nip.length < 10 ? <Text style={styles.muted}>Wpisano {nip.length} z 10 cyfr.</Text> : null}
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
                      wizard ? "Potwierdź i przejdź do podatków" : "Zapisz firmę na urządzeniu"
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
                  ) : null}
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
          {!wizard && company && !demo && section === "ksef" ? (
            <KsefSetup nip={company.nip} />
          ) : null}
          {!wizard && section === "data" ? (
            <>
              <Text accessibilityRole="header" style={styles.heading}>
                Dane lokalne i prywatność
              </Text>
              <Text style={styles.muted}>
                Profil firmy, faktury i rozliczenia są zapisane na urządzeniu.
                Token KSeF jest przechowywany w bezpiecznej pamięci.
              </Text>
              <View style={styles.card}>
                <Text style={styles.heading}>Zmiana urządzenia</Text>
                {company&&!demo?<PortableBackupPanel nip={company.nip} onRestored={()=>setBackupRevision(v=>v+1)}/>:null}
                <Text style={styles.muted}>
                  Po odtworzeniu kopii połącz KSeF i zsynchronizuj historię.
                </Text>
              </View>
              <FreeListRow icon="shield-checkmark-outline" title="Polityka prywatności" onPress={() => setSection("privacy")} />
              <FreeListRow icon="help-circle-outline" title="Pomoc i źródła" onPress={() => { setHelpFromPrivacy(true); setSection("help"); }} />
              <Pressable accessibilityRole="button" onPress={erase} style={styles.link}>
                <Text style={styles.danger}>Usuń lokalny profil</Text>
              </Pressable>
            </>
          ) : null}
          {!wizard && section === "privacy" ? (
            <>
              <Text accessibilityRole="header" style={styles.heading}>Polityka prywatności · Ryczałt IT</Text>
              <Text style={styles.muted}>Ryczałt IT jest niezależną aplikacją. W trybie samodzielnym nie zakładasz konta Ryczałt IT. Profil, faktury i dane rozliczeń pozostają na urządzeniu, a token KSeF jest przechowywany w bezpiecznym magazynie systemowym.</Text>
              <Text style={styles.muted}>Wyszukiwanie firmy wysyła NIP do oficjalnego Wykazu podatników VAT. Połączenie KSeF służy do uwierzytelnienia i pobrania faktur z oficjalnej usługi. Przy automatycznym przeliczeniu waluty aplikacja przesyła do NBP walutę i zakres dat. Przypomnienia są planowane lokalnie przez Androida.</Text>
              <Text style={styles.muted}>Dane lokalne pozostają na urządzeniu do usunięcia profilu lub aplikacji. Eksportowana, nieszyfrowana przez aplikację kopia JSON zawiera dane finansowe i nie zawiera tokenu KSeF. Kopia pozostaje w miejscu wskazanym przez użytkownika (również u wybranego dostawcy chmury) i trzeba usunąć ją osobno. Usunięcie tokenu z urządzenia nie unieważnia go w KSeF.</Text>
              <Text style={styles.muted}>Wydawca: Alex Kotik. Kontakt w sprawie prywatności: alex.kotik.net@gmail.com. W wiadomości nie podawaj tokenu ani danych faktur.</Text>
              <FreeListRow
                icon="open-outline"
                title="Pełna polityka prywatności"
                subtitle="Przechowywanie, usuwanie danych i prawa użytkownika"
                onPress={openPrivacyPolicy}
              />
            </>
          ) : null}
          {!wizard && section === "help" ? (
            <>
              <Text accessibilityRole="header" style={styles.heading}>Pomoc i źródła</Text>
              <Text style={styles.muted}>Przy problemach z KSeF sprawdź dostęp do odczytu i datę ostatniego importu. W zgłoszeniu nie podawaj tokenu ani danych faktur.</Text>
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
  refreshButton: {minWidth:48,minHeight:48,alignItems:"center",justifyContent:"center"},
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

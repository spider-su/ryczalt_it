import { SupplierVatRulesEditor } from "./SupplierVatRulesEditor";
import { changeCompany } from "./companyWrites";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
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
import { loadCompany, removeCompany, saveCompany } from "./localCompany";
import { deleteKsefToken } from "./ksefCredentials";
import { KsefSetup } from "./KsefSetup";
import { LocalAccountingOverview } from "./LocalAccountingOverview";
import { deleteInvoiceLedger } from "./jsonInvoiceLedger";
import { TaxSettingsWizard } from "./TaxSettingsWizard";
import { freeColors as c } from "./freePalette";

type Screen = "home" | "invoices" | "taxes" | "settings";
type SettingsSection = "company" | "tax" | "ksef" | "suppliers";
const tabs = [
  ["home", "Pulpit"],
  ["invoices", "Faktury"],
  ["taxes", "Podatki"],
  ["settings", "Ustawienia"],
] as const;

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
  const [company, setCompany] = useState<VatCompany | null>(null);
  const [candidate, setCandidate] = useState<VatCompany | null>(null);
  const [nip, setNip] = useState("");
  const [screen, setScreen] = useState<Screen>("home");
  const [month, setMonth] = useState(currentMonth);
  const [section, setSection] = useState<SettingsSection | null>(null);
  const [settingsRevision, setSettingsRevision] = useState(0);

  function navigate(target: Screen) {
    if (screen === "settings" && target !== "settings")
      setSettingsRevision((value) => value + 1);
    setScreen(target);
    setSection(null);
  }

  useEffect(() => {
    if (screen !== "settings") return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (section) setSection(null);
        else {
          setSettingsRevision((value) => value + 1);
          setScreen("home");
        }
        return true;
      },
    );
    return () => subscription.remove();
  }, [screen, section]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadCompany()
      .then((saved) => {
        if (live) {
          setCompany(saved);
          if (saved) setNip(saved.nip);
        }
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
      await changeCompany(async () => {
        if (company && company.nip !== candidate.nip) {
          // Remove the old company credential before changing the active identity.
          await deleteKsefToken();
        }
        await saveCompany(candidate);
      });
      if (candidate.nip !== company?.nip) setMonth(currentMonth());
      setScreen("home");
      setSection(null);
      setSettingsRevision((value) => value + 1);
      setCompany(candidate);
      setCandidate(null);
      setNip(candidate.nip);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Nie można zapisać firmy.",
      );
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
              })
              .catch(() => setError("Nie udało się usunąć danych."));
          },
        },
      ],
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.brand}>
          Ryczałt IT
        </Text>
        {company ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {company.name}
          </Text>
        ) : null}
      </View>
      {company && !loading ? (
        <View
          style={[styles.workspace, screen === "settings" && styles.hidden]}
          importantForAccessibility={
            screen === "settings" ? "no-hide-descendants" : "auto"
          }
        >
          <LocalAccountingOverview
            key={company.nip}
            nip={company.nip}
            mode={screen === "settings" ? "home" : screen}
            month={month}
            onMonthChange={setMonth}
            latestMonth={currentMonth()}
            settingsRevision={settingsRevision}
            onNavigate={navigate}
            onSettings={(item) => {
              setSection(item);
              setScreen("settings");
            }}
          />
        </View>
      ) : null}
      {!company || screen === "settings" ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          {loading ? <ActivityIndicator color={c.accent} /> : null}
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          {company && screen === "settings" && !section ? (
            <>
              <Text accessibilityRole="header" style={styles.heading}>
                Ustawienia
              </Text>
              <Action
                label="Firma i NIP"
                onPress={() => setSection("company")}
              />
              <Action
                label="Konfiguracja podatkowa"
                onPress={() => setSection("tax")}
              />
              <Action
                label="Dostęp do KSeF"
                onPress={() => setSection("ksef")}
              />
              <Action label="Dostawcy i odliczenie VAT" onPress={() => setSection("suppliers")} />
            </>
          ) : null}
          {company && section ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setSection(null)}
              style={styles.link}
            >
              <Text style={styles.back}>‹ Ustawienia</Text>
            </Pressable>
          ) : null}
          {!loading && (!company || section === "company") ? (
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
                    label="Zapisz firmę na urządzeniu"
                    disabled={busy}
                    onPress={() => void confirm()}
                  />
                </View>
              ) : null}
              {company ? (
                <View style={styles.card}>
                  <Text style={styles.heading}>Zapisana firma</Text>
                  <CompanyDetails company={company} />
                  <Pressable
                    accessibilityRole="button"
                    onPress={erase}
                    style={styles.link}
                  >
                    <Text style={styles.danger}>Usuń lokalny profil</Text>
                  </Pressable>
                </View>
              ) : null}
            </>
          ) : null}
          {company && section === "tax" ? (
            <TaxSettingsWizard nip={company.nip} />
          ) : null}
          {company && section === "suppliers" ? <SupplierVatRulesEditor nip={company.nip} /> : null}
          {company && section === "ksef" ? (
            <KsefSetup nip={company.nip} />
          ) : null}
        </ScrollView>
      ) : null}
      {company && !loading ? (
        <View style={styles.tabs}>
          {tabs.map(([key, label]) => (
            <Tab
              key={key}
              label={label}
              selected={screen === key}
              onPress={() => navigate(key)}
            />
          ))}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function Tab({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.tab, selected && styles.tabActive]}
    >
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
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      onPress={onPress}
      disabled={disabled}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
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
  header: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 14 },
  brand: { fontSize: 26, fontWeight: "800", color: c.text },
  subtitle: { fontSize: 12, color: c.secondary, marginTop: 4 },
  workspace: { flex: 1 },
  hidden: { display: "none" },
  back: { color: c.accent, fontWeight: "600" },
  tabs: {
    flexDirection: "row",
    backgroundColor: c.surface,
    borderTopColor: c.border,
    borderTopWidth: 1,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    minHeight: 56,
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 3,
  },
  tabActive: { backgroundColor: c.accentSoft },
  tabText: {
    textAlign: "center",
    fontSize: 12,
    fontWeight: "600",
    color: c.secondary,
  },
  tabTextActive: { color: c.accent },
  content: { padding: 20, gap: 14, paddingBottom: 48 },
  heading: { fontSize: 19, fontWeight: "700", color: c.text, marginBottom: 8 },
  muted: { color: c.secondary, lineHeight: 21, fontSize: 14 },
  note: { color: c.secondary, lineHeight: 24, marginTop: 12 },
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
    padding: 16,
    alignItems: "center",
    marginTop: 10,
  },
  disabled: { opacity: 0.45 },
  buttonText: { color: c.onAccent, fontWeight: "700" },
  card: {
    backgroundColor: c.surface,
    borderRadius: 15,
    padding: 18,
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

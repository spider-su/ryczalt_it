import { freeColors as c } from "./freePalette";
import { useEffect, useState } from "react";
import * as Clipboard from "expo-clipboard";
import {
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  deleteKsefToken,
  loadKsefCredentialMetadata,
  saveKsefToken,
  getKsefTokenForAuthentication,
  type KsefCredentialMetadata,
} from "./ksefCredentials";
import { KsefAuthClient, KsefAuthError } from "./ksefAuth";
import { KsefInvoiceReader } from "./ksefInvoiceReader";
import { findKsefRateLimit } from "./ksefRateLimit";
import { KsefAndroidEncryptor } from "./ksefNativeEncryption";
import { companyRevision, serializeCompanyWrite } from "./companyWrites";
import { loadCompany } from "./localCompany";

export function KsefSetup({
  nip,
  onContinue,
  completing = false,
}: {
  nip: string;
  onContinue?: (verified: boolean) => void;
  completing?: boolean;
}) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [token, setToken] = useState("");
  const [metadata, setMetadata] = useState<KsefCredentialMetadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setMetadata(null);
    setToken("");
    setGuideOpen(false);
    setVerified(false);
    setError(null);
    void loadKsefCredentialMetadata(nip)
      .then((value) => {
        if (live) setMetadata(value);
      })
      .catch(() => {
        if (live)
          setError("Nie można odczytać bezpiecznego magazynu danych KSeF.");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [nip]);

  function withActiveCompany<T>(revision: number, write: () => Promise<T>) {
    return serializeCompanyWrite(async () => {
      if (companyRevision() !== revision || (await loadCompany())?.nip !== nip)
        throw new Error("Zmieniono aktywną firmę.");
      return write();
    });
  }

  async function save() {
    if (!token.trim() || saving || loading || verifying || completing) return;
    setSaving(true);
    setError(null);
    try {
      setMetadata(
        await withActiveCompany(companyRevision(), () =>
          saveKsefToken(nip, token),
        ),
      );
      setVerified(false);
      setToken("");
    } catch {
      setError(
        "Nie udało się bezpiecznie zapisać tokenu. Nie jest on aktywny.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function verifyConnection() {
    if (verifying || saving || loading || completing || !metadata) return;
    setVerifying(true);
    setError(null);
    setVerified(false);
    try {
      const revision = companyRevision();
      const savedToken = await getKsefTokenForAuthentication(nip);
      if (!savedToken) throw new Error("Nie znaleziono zapisanego tokenu.");
      // Only official production KSeF endpoints; auth tokens stay in memory and
      // are discarded immediately. Do not persist API JWTs or log exceptions.
      const auth = new KsefAuthClient("production", new KsefAndroidEncryptor());
      const { accessToken } = await auth.authenticate(nip, savedToken);
      const reader = new KsefInvoiceReader(fetch, true, () => withActiveCompany(revision, async () => {}));
      // A tiny, read-only metadata query confirms permission even with zero invoices.
      const to = new Date();
      const from = new Date(to.getTime() - 24 * 60 * 60 * 1000);
      await reader.list(accessToken, "Subject1", from.toISOString(), to.toISOString(), 0, 10);
      await withActiveCompany(revision, async () => {});
      setVerified(true);
    } catch (reason) {
      const limit = findKsefRateLimit(reason);
      setError(limit ? limit.message : reason instanceof KsefAuthError && reason.kind === "denied"
        ? "KSeF odrzucił uwierzytelnienie. Sprawdź cały token i NIP firmy."
        : reason instanceof Error && /HTTP 403/.test(reason.message)
          ? "Brak dostępu do faktur. Wygeneruj token z uprawnieniem do przeglądania faktur."
          : "Nie można potwierdzić dostępu do faktur. Sprawdź token i dostępność KSeF, a następnie spróbuj ponownie.");
    } finally {
      setVerifying(false);
    }
  }

  async function openPortal() {
    try {
      await Linking.openURL("https://ap.ksef.mf.gov.pl/");
    } catch {
      setError("Nie udało się otworzyć KSeF. Otwórz ap.ksef.mf.gov.pl w przeglądarce.");
    }
  }

  async function copyGuideValue(value: string) {
    try {
      await Clipboard.setStringAsync(value);
    } catch {
      setError("Nie udało się skopiować tekstu. Możesz wpisać go ręcznie.");
    }
  }

  function disconnect() {
    const revision = companyRevision();
    Alert.alert(
      "Usuń token KSeF?",
      "Token zostanie usunięty z tego urządzenia. Nie zostanie unieważniony w systemie KSeF.",
      [
        { text: "Anuluj", style: "cancel" },
        {
          text: "Usuń",
          style: "destructive",
          onPress: () => {
            void withActiveCompany(revision, deleteKsefToken)
              .then(() => {
                setMetadata(null);
                setToken("");
                setVerified(false);
                setError(null);
              })
              .catch(() => setError("Nie udało się usunąć tokenu."));
          },
        },
      ],
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Dostęp do KSeF</Text>
      <Text style={styles.help}>
        Połącz KSeF, aby pobierać faktury i obliczać podatki. Wystarczy dostęp do odczytu.
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: guideOpen }}
        onPress={() => setGuideOpen(value => !value)}
        style={styles.guideCard}
      >
        <Text style={styles.strong}>Nie mam tokena KSeF {guideOpen ? "−" : "+"}</Text>
        <Text style={styles.help}>Pomożemy Ci go wygenerować.</Text>
      </Pressable>
      {guideOpen ? (
        <View style={styles.guideCard}>
          <Text style={styles.strong}>1. Zaloguj się w oficjalnym KSeF</Text>
          <Text style={styles.help}>Użyj np. Profilu Zaufanego. Logowanie odbywa się poza Ryczałt IT.</Text>
          <Pressable accessibilityRole="button" onPress={() => void openPortal()} style={styles.button}>
            <Text style={styles.buttonText}>Otwórz KSeF ↗</Text>
          </Pressable>
          <Text style={styles.strong}>2. Wybierz kontekst swojej firmy</Text>
          <Text style={styles.help}>NIP: {nip}</Text>
          <Pressable accessibilityRole="button" onPress={() => void copyGuideValue(nip)} style={styles.buttonAlt}>
            <Text style={styles.continueText}>Kopiuj NIP</Text>
          </Pressable>
          <Text style={styles.strong}>3. Utwórz token</Text>
          <Text style={styles.help}>W menu Tokeny wybierz generowanie tokena. Proponowana nazwa: Ryczałt IT.</Text>
          <Pressable accessibilityRole="button" onPress={() => void copyGuideValue("Ryczałt IT")} style={styles.buttonAlt}>
            <Text style={styles.continueText}>Kopiuj nazwę tokena</Text>
          </Pressable>
          <Text style={styles.strong}>4. Wybierz tylko przeglądanie faktur (InvoiceRead)</Text>
          <Text style={styles.help}>Nie zaznaczaj wystawiania faktur ani zarządzania uprawnieniami.</Text>
          <Text style={styles.strong}>5. Wygeneruj i skopiuj token</Text>
          <Text style={styles.help}>Token jest wyświetlany tylko raz. Nie udostępniaj go innym osobom.</Text>
          <Text style={styles.strong}>6. Wróć do Ryczałt IT</Text>
          <Text style={styles.help}>Wklej token poniżej, zapisz go i sprawdź połączenie.</Text>
          <Pressable accessibilityRole="button" onPress={() => setGuideOpen(false)} style={styles.buttonAlt}>
            <Text style={styles.continueText}>Mam token — zamknij instrukcję</Text>
          </Pressable>
        </View>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {loading ? <Text>Sprawdzanie bezpiecznego magazynu…</Text> : null}
      {metadata && !loading ? (
        <>
          <View style={styles.statusCard}>
          <Text style={styles.ok}>
            Token zapisany na urządzeniu dla NIP {metadata.nip}
          </Text>
          <Text style={styles.help}>
            Zapisano: {new Date(metadata.savedAt).toLocaleDateString("pl-PL")}.
          </Text>
          <Text style={styles.help}>Środowisko: produkcyjne · wymagane InvoiceRead</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: verifying || saving }}
            disabled={verifying || saving}
            onPress={() => void verifyConnection()}
            style={styles.button}
          >
            <Text style={styles.buttonText}>
              {verifying
                ? "Sprawdzanie połączenia…"
                : "Sprawdź połączenie z KSeF"}
            </Text>
          </Pressable>
          {verified ? (
            <Text style={styles.ok}>
              Połączenie z KSeF i dostęp do odczytu faktur potwierdzone.
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={saving || verifying}
            onPress={disconnect}
            style={styles.buttonAlt}
          >
            <Text style={styles.red}>Usuń token z urządzenia</Text>
          </Pressable>
        </>
      ) : null}
      {!loading ? (
        <>
          <Text style={styles.strong}>
            {metadata ? "Zastąp zapisany token" : "Token KSeF"}
          </Text>
          <TextInput
            style={styles.input}
            accessibilityLabel="Token KSeF"
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            secureTextEntry
            value={token}
            onChangeText={setToken}
            placeholder="Wklej token KSeF"
            editable={!saving && !verifying && !completing}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: saving || verifying || completing || !token.trim() }}
            disabled={saving || verifying || completing || !token.trim()}
            style={[
              styles.button,
              (saving || verifying || completing || !token.trim()) && styles.disabled,
            ]}
            onPress={() => void save()}
          >
            <Text style={styles.buttonText}>Zapisz bezpiecznie</Text>
          </Pressable>
        </>
      ) : null}
      <Text style={styles.help}>
        Faktury są pobierane bezpośrednio z KSeF od stycznia 2026 r. Token jest
        przechowywany w bezpiecznej pamięci urządzenia.
      </Text>
      {onContinue ? (
        <>
          <Pressable
            accessibilityRole="button"
            disabled={!verified || loading || saving || verifying || completing}
            accessibilityState={{ disabled: !verified || loading || saving || verifying || completing }}
            onPress={() => onContinue(true)}
            style={[styles.button, (!verified || loading || saving || verifying || completing) && styles.disabled]}
          >
            <Text style={styles.buttonText}>Zakończ konfigurację i pobierz faktury</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={loading || saving || verifying || completing}
            accessibilityState={{ disabled: loading || saving || verifying || completing }}
            onPress={() => onContinue(false)}
            style={[styles.buttonAlt, styles.continue]}
          >
            <Text style={styles.continueText}>Pomiń KSeF i przejdź do pulpitu</Text>
          </Pressable>
          <Text style={styles.help}>Połączenie możesz skonfigurować później w Ustawieniach. Zapisany token pozostanie na urządzeniu.</Text>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12, paddingTop: 12 },
  guideCard: { gap: 10, padding: 16, backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border },
  statusCard:{gap:6,padding:16,backgroundColor:c.successSoft,borderRadius:16},
  title: { fontSize: 20, fontWeight: "700", color: c.text },
  help: { color: c.secondary, lineHeight: 21 },
  strong: { fontWeight: "700", color: c.text },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    padding: 14,
  },
  button: {
    padding: 14,
    minHeight:48,
    justifyContent:"center",
    alignItems: "center",
    backgroundColor: c.accent,
    borderRadius: 12,
  },
  buttonText: { color: c.onAccent, fontWeight: "700" },
  buttonAlt: { paddingVertical: 10 },
  disabled: { opacity: 0.45 },
  red: { color: c.danger, fontWeight: "700" },
  ok: { color: c.success, fontWeight: "600" },
  continue: {
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: c.accentSoft,
    borderRadius: 12,
  },
  continueText: { color: c.accent, fontWeight: "700" },
  error: { color: c.danger, fontWeight: "600" },
});

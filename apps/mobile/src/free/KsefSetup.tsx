import { freeColors as c } from "./freePalette";
import { useEffect, useState } from "react";
import {
  Alert,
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
import { KsefAuthClient } from "./ksefAuth";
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
    if (!token.trim() || saving || loading) return;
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
    if (verifying || loading || !metadata) return;
    setVerifying(true);
    setError(null);
    setVerified(false);
    try {
      const savedToken = await getKsefTokenForAuthentication(nip);
      if (!savedToken) throw new Error("Nie znaleziono zapisanego tokenu.");
      // Only official production KSeF endpoints; auth tokens stay in memory and
      // are discarded immediately. Do not persist API JWTs or log exceptions.
      const auth = new KsefAuthClient("production", new KsefAndroidEncryptor());
      await auth.authenticate(nip, savedToken);
      setVerified(true);
    } catch {
      setError(
        "KSeF nie potwierdził połączenia. Sprawdź token, uprawnienia oraz dostępność systemu.",
      );
    } finally {
      setVerifying(false);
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
        Utwórz token z uprawnieniem{" "}
        <Text style={styles.strong}>InvoiceRead</Text> dla NIP {nip} w
        oficjalnym systemie KSeF. Nie nadaj aplikacji uprawnień do wystawiania
        faktur.
      </Text>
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
              Uwierzytelnienie KSeF zakończone pomyślnie w tej sesji.
              Uprawnienia odczytu faktur nie zostały jeszcze sprawdzone.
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
            editable={!saving}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: saving || !token.trim() }}
            disabled={saving || !token.trim()}
            style={[
              styles.button,
              (saving || !token.trim()) && styles.disabled,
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

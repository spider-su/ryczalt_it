import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { companyRevision, serializeCompanyWrite } from "./companyWrites";
import { freeColors as c } from "./freePalette";
import { loadCompany } from "./localCompany";
import {
  inferMonthPaid,
  loadManualMonthPaid,
  saveManualMonthPaid,
} from "./monthlyPaymentStatus";

type Props = {
  nip: string;
  month: string;
  currentMonth: string;
  summaryOnly?: boolean;
};

export function MonthPaymentStatus({
  nip,
  month,
  currentMonth,
  summaryOnly,
}: Props) {
  const [manual, setManual] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const writing = useRef(false);
  const inferred = inferMonthPaid(month, currentMonth);

  useEffect(() => {
    let active = true;
    void loadManualMonthPaid(nip, month)
      .then((value) => {
        if (active) setManual(value);
      })
      .catch(() => {
        if (active) setError("Nie można odczytać statusu płatności.");
      });
    return () => {
      active = false;
    };
  }, [nip, month]);

  async function toggle(next: boolean) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError(null);
    const revision = companyRevision();
    try {
      await serializeCompanyWrite(async () => {
        if (
          companyRevision() !== revision ||
          (await loadCompany())?.nip !== nip
        )
          throw new Error("Active company changed");
        await saveManualMonthPaid(nip, month, next);
      });
      setManual(next);
    } catch {
      setError("Nie można zapisać statusu płatności.");
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={summaryOnly ? undefined : styles.card}>
      {summaryOnly ? null : (
        <Text accessibilityRole="header" style={styles.title}>
          Płatność za miesiąc
        </Text>
      )}
      <Text
        accessibilityLiveRegion="polite"
        style={manual || inferred ? styles.paid : styles.status}
      >
        {manual === null
          ? error
            ? "Status niedostępny"
            : "Wczytywanie statusu…"
          : manual
            ? "Opłacony · oznaczono ręcznie"
            : inferred
              ? "Opłacony · założenie dla starszego miesiąca"
              : "Brak oznaczenia płatności"}
      </Text>
      {!summaryOnly && manual !== null && (manual || !inferred) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          style={[styles.button, busy && styles.disabled]}
          onPress={() => void toggle(!manual)}
        >
          <Text style={styles.buttonText}>
            {busy
              ? "Zapisywanie…"
              : manual
                ? "Cofnij oznaczenie"
                : "Oznacz miesiąc jako opłacony"}
          </Text>
        </Pressable>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 16,
    backgroundColor: c.surface,
  },
  title: { color: c.text, fontWeight: "700", fontSize: 16 },
  paid: { color: c.success, fontWeight: "600" },
  status: { color: c.secondary },
  button: {
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 12,
    paddingHorizontal: 8,
    backgroundColor: c.accentSoft,
  },
  buttonText: { color: c.accent, fontWeight: "700", textAlign: "center" },
  disabled: { opacity: 0.5 },
  error: { color: c.danger },
});

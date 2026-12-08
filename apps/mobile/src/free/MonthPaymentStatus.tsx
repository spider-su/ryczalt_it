import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { formatMinorUnits } from "../utils/money";
import { companyRevision, serializeCompanyWrite } from "./companyWrites";
import { freeColors as c } from "./freePalette";
import { loadCompany } from "./localCompany";
import { reconcileMonthEndReminders } from "./MonthEndReminderSettings";
import {
  describePayment,
  loadPaymentRecords,
  loadObligationMarks,
  saveObligationMarks,
  type MonthLiability,
  type ObligationKey,
  type ObligationMarks,
} from "./monthlyPaymentStatus";
import { taxDeadline } from "./taxDeadlines";

const keys = ["pit", "vat", "zus"] as const;
export const obligationLabels = { pit: "Ryczałt", vat: "VAT", zus: "ZUS" };

type Props = {
  nip: string;
  month: string;
  heading?: string;
  liability?: MonthLiability;
  estimates?: Partial<Record<ObligationKey, string>>;
  obligation?: ObligationKey;
  warnings?: string[];
  missing?: string[];
  onChanged: () => void;
  actionOnly?: boolean;
};

export function MonthPaymentStatus({
  nip,
  month,
  heading,
  liability,
  estimates,
  obligation,
  warnings = [],
  missing = [],
  onChanged,
  actionOnly,
}: Props) {
  const [marks, setMarks] = useState<ObligationMarks | null>(null);
  const [legacy, setLegacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const writing = useRef(false);

  useEffect(() => {
    let active = true;
    void loadPaymentRecords(nip, month)
      .then((records) => {
        if (!active) return;
        setMarks(records.marks);
        setLegacy(records.legacy);
      })
      .catch(() => {
        if (active) setError("Nie można odczytać płatności.");
      });
    return () => {
      active = false;
    };
  }, [nip, month]);

  const allConfirmed =
    marks !== null &&
    keys.every(
      (key) => marks[key] !== undefined && liability?.[key] === marks[key],
    );
  const disabled = busy || marks === null || !liability;

  async function save(
    snapshot: MonthLiability,
    expected: ObligationMarks,
    undo: boolean,
  ) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError(null);
    const revision = companyRevision();
    try {
      const next = await serializeCompanyWrite(async () => {
        if (
          companyRevision() !== revision ||
          (await loadCompany())?.nip !== nip
        )
          throw new Error("Active company changed");
        const updated = await loadObligationMarks(nip, month);
        if (!keys.every((key) => updated[key] === expected[key]))
          throw new Error("Payment status changed");
        for (const key of keys) {
          if (undo) delete updated[key];
          else updated[key] = snapshot[key];
        }
        await saveObligationMarks(nip, month, updated);
        return updated;
      });
      setMarks(next);
      onChanged();
      void reconcileMonthEndReminders(nip).catch(() => undefined);
    } catch {
      setError(
        "Nie można zapisać płatności. Sprawdź aktualny stan i spróbuj ponownie.",
      );
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function reviewChange() {
    if (!marks || !liability) return;
    const amounts = keys
      .map(
        (key) =>
          `${obligationLabels[key]}: ${formatMinorUnits(liability[key], "zł")}`,
      )
      .join("\n");
    Alert.alert(
      allConfirmed
        ? "Cofnij oznaczenia za miesiąc?"
        : "Oznacz trzy płatności jako zapłacone?",
      `${month}\n${amounts}\n\n${!allConfirmed && warnings.length ? "Kwoty są szacunkowe. Oznacz je tylko, jeśli odpowiadają faktycznym płatnościom. Zapis nie zatwierdza wyliczenia podatku.\n\n" : ""}Zmiana dotyczy zapisów w aplikacji. Nie zleca przelewu.`,
      [
        { text: "Anuluj", style: "cancel" },
        {
          text: allConfirmed ? "Cofnij oznaczenia" : "Zapisz oznaczenia",
          onPress: () => void save(liability, marks, allConfirmed),
        },
      ],
    );
  }

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        {heading ?? (obligation ? "Wyliczenie i płatność" : "Oznaczenia płatności")}
      </Text>
      {marks === null && !error ? (
        <Text style={styles.status}>Wczytywanie płatności…</Text>
      ) : null}
      {!actionOnly &&
        marks !== null &&
        (obligation ? [obligation] : keys).map((key) => {
          const recorded = marks[key];
          const amount = liability?.[key];
          const estimate = amount ?? estimates?.[key];
          const delta =
            recorded !== undefined && amount !== undefined
              ? BigInt(amount) - BigInt(recorded)
              : null;
          const changed = delta !== null && delta !== 0n;
          const status = describePayment(recorded, amount, legacy);
          return (
            <View key={key} style={styles.paymentRow}>
              <Text style={styles.title}>{obligationLabels[key]}</Text>
              <Text style={styles.status}>
                {taxDeadline(month, key) < new Date(new Date().setHours(0, 0, 0, 0)) && recorded !== amount ? "Termin minął" : "Termin"}: {taxDeadline(month, key).toLocaleDateString("pl-PL")}
              </Text>
              <Text style={styles.status}>
                {estimate === undefined
                  ? "Kwota do ustalenia"
                  : `${amount === undefined || warnings.length ? "Wstępny szacunek" : "Bieżący szacunek"}: ${formatMinorUnits(estimate, "zł")}`}
              </Text>
              <Text style={[styles.status, changed && styles.warning]}>
                {status}
              </Text>
              {recorded !== undefined &&
              (changed || obligation || amount === undefined) ? (
                <Text style={styles.status}>
                  Poprzednio oznaczono: {formatMinorUnits(recorded, "zł")}
                </Text>
              ) : null}
              {changed ? (
                <Text style={styles.warning}>
                  Różnica do weryfikacji:{" "}
                  {formatMinorUnits(delta.toString(), "zł")}
                </Text>
              ) : null}
            </View>
          );
        })}
      {marks !== null && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled, busy }}
          disabled={disabled}
          onPress={reviewChange}
          style={[styles.button, disabled && styles.disabled]}
        >
          <Text style={styles.buttonText}>
            {allConfirmed
              ? "Cofnij oznaczenia za miesiąc"
              : "Oznacz płatności za miesiąc"}
          </Text>
        </Pressable>
      )}
      {liability && warnings.length > 0 && marks !== null ? (
        <Text style={styles.warning}>Kwoty szacunkowe. Oznacz tylko faktycznie opłacone kwoty. Nie zatwierdza to wyliczenia podatków.</Text>
      ) : null}
      {!liability && marks !== null ? (
        <Text style={styles.status}>
          Zapis oznaczeń wymaga kwot ryczałtu, VAT i ZUS.
        </Text>
      ) : null}
      {!liability && missing.map((reason, index) => <Text key={index} style={styles.warning}>{reason}</Text>)}
      {error ? (
        <Text accessibilityRole="alert" style={styles.warning}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 16,
    backgroundColor: c.surface,
  },
  title: { color: c.text, fontWeight: "700", fontSize: 16 },
  status: { color: c.secondary, fontSize: 14 },
  warning: { color: c.warning, fontWeight: "600" },
  paymentRow: {
    gap: 4,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  button: {
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: c.accentSoft,
  },
  buttonText: { color: c.accent, fontWeight: "700", textAlign: "center" },
  disabled: { opacity: 0.45 },
});

import { formatMinorUnitsSummary, formatEditableMinorUnits as toDisplay } from "../utils/money";
import { freeColors as c } from "./freePalette";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import {
  loadTaxSettings,
  saveTaxSettings,
  settingsForMonth,
  type TaxSettings,
} from "./taxSettings";

const fields = [
  ["priorYearRevenueMinor", "Przewidywany roczny przychód dla ZUS (PLN, opcjonalnie)"],
] as const;
type AmountField = (typeof fields)[number][0];
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const toMinor = (value: string): string => {
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(value.trim()))
    throw Error("Wpisz poprawną kwotę PLN");
  const [whole, cents = ""] = value.trim().replace(",", ".").split(".");
  return (BigInt(whole!) * 100n + BigInt(cents.padEnd(2, "0"))).toString();
};
export function TaxSettingsWizard({
  nip,
  onSaved,
}: {
  nip: string;
  onSaved?: () => void;
}) {
  const [history, setHistory] = useState<TaxSettings[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [month, setMonth] = useState(thisMonth);
  const [jdgActive, setJdgActive] = useState(true);
  const [qualifyingUop, setQualifyingUop] = useState(false);
  const [voluntarySickness, setVoluntarySickness] = useState(false);
  const [values, setValues] = useState<Record<AmountField, string>>({
    priorYearRevenueMinor: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    let active = true;
    void loadTaxSettings(nip)
      .then((v) => {
        if (active) {
          setHistory(v);
          setLoaded(true);
          if (!v.length) setMonth("2026-01");
        }
      })
      .catch((e) => {
        if (active)
          setError(
            e instanceof Error ? e.message : "Nie można odczytać ustawień",
          );
      });
    return () => {
      active = false;
    };
  }, [nip]);
  const effective =
    loaded && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
      ? settingsForMonth(history, month)
      : null;
  useEffect(() => {
    if (!loaded || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
    const existing = settingsForMonth(history, month);
    if (!existing) return;
    setValues({
      priorYearRevenueMinor: existing.priorYearRevenueMinor === "0" ? "" : toDisplay(existing.priorYearRevenueMinor),
    });
    setJdgActive(existing.jdgActive ?? true);
    setQualifyingUop(existing.qualifyingUop ?? false);
    setVoluntarySickness(existing.voluntarySickness ?? false);
  }, [loaded, history, month]);
  function copyPrevious() {
    if (!effective) return;
    setValues({
      priorYearRevenueMinor: effective.priorYearRevenueMinor === "0" ? "" : toDisplay(effective.priorYearRevenueMinor),
    });
    setJdgActive(effective.jdgActive ?? true);
    setQualifyingUop(effective.qualifyingUop ?? false);
    setVoluntarySickness(effective.voluntarySickness ?? false);
    setSaved(false);
  }
  async function submit() {
    if (!loaded || saving) return;
    setError(null);
    setSaving(true);
    try {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < "2026-01")
        throw Error("Miesiąc musi być od 2026-01");
      if (history.some((s) => s.effectiveFrom === month) && month < thisMonth())
        throw Error(
          "Zamkniętych wcześniejszych wersji nie zmieniamy. Wybierz bieżący lub przyszły miesiąc.",
        );
      const original = history.find((s) => s.effectiveFrom === month);
      const settings: TaxSettings = {
        ...original,
        effectiveFrom: month,
        ryczaltRate: "12",
        vatPayer: true,
        settlement: "monthly",
        priorYearRevenueMinor: values.priorYearRevenueMinor.trim() ? toMinor(values.priorYearRevenueMinor) : "0",
        openingVatMinor: original?.openingVatMinor ?? "0",
        paidZusSocialMinor: original?.paidZusSocialMinor ?? "0",
        paidZusHealthMinor: original?.paidZusHealthMinor ?? "0",
        jdgActive,
        qualifyingUop,
        voluntarySickness,
      };
      await saveTaxSettings(nip, settings);
      setHistory(await loadTaxSettings(nip));
      setSaved(true);
      setEditing(false);
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nie można zapisać ustawień");
    } finally {
      setSaving(false);
    }
  }
  const [key, label] = fields[0];
  const active = settingsForMonth(history, thisMonth());
  if (!onSaved && loaded && history.length > 0 && !editing) return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.heading}>Konfiguracja podatkowa</Text>
      <View style={styles.historyRow}>
        <Text style={styles.hint}>Aktywna konfiguracja {active ? "· od "+active.effectiveFrom : "— brak"}</Text>
        {active ? <>
          <Text style={{fontSize:26,fontWeight:"800",color:c.text}}>Ryczałt 12%</Text>
          <Text style={styles.label}>VAT czynny · miesięczny</Text>
          <Text style={styles.hint}>{active.jdgActive===false?"JDG nieaktywna":active.qualifyingUop?"UoP + JDG":"JDG"}</Text>
          <Text style={styles.hint}>Roczny przychód przyjęty do szacunku ZUS: {active.priorYearRevenueMinor==="0"?"domyślny najwyższy próg":formatMinorUnitsSummary(active.priorYearRevenueMinor,"zł")}</Text>
        </>:null}
      </View>
      <Pressable accessibilityRole="button" style={styles.save} onPress={()=>{setMonth(thisMonth());copyPrevious();setEditing(true);}}><Text style={styles.saveText}>Zmień konfigurację</Text></Pressable>
      {saved?<Text accessibilityLiveRegion="polite" style={styles.hint}>Zapisano nową wersję ustawień.</Text>:null}
      <Text style={styles.heading}>Historia ustawień</Text>
      {[...history].reverse().map(v=><View key={v.effectiveFrom} style={styles.historyRow}><Text style={styles.label}>Od {v.effectiveFrom}</Text><Text style={styles.hint}>12% · VAT miesięczny · {v.jdgActive===false?"JDG nieaktywna":v.qualifyingUop?"UoP + JDG":"JDG"}</Text></View>)}
    </View>
  );
  return (
    <View style={styles.container}>
      {!onSaved ? (
        <Text style={styles.heading}>Ustawienia podatkowe</Text>
      ) : null}
      <Text style={styles.hint}>
        JDG • ryczałt 12% • czynny VAT • rozliczenie miesięczne
      </Text>
      {onSaved && history.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={onSaved}
          disabled={saving}
          style={styles.link}
        >
          <Text style={styles.action}>Użyj zapisanej konfiguracji</Text>
        </Pressable>
      ) : null}
      {!onSaved && history.length>0 ? <Pressable accessibilityRole="button" disabled={saving} onPress={()=>setEditing(false)} style={styles.link}><Text style={styles.action}>‹ Anuluj edycję</Text></Pressable>:null}
      <Text style={styles.label}>Obowiązuje od miesiąca (RRRR-MM)</Text>
      <TextInput
        accessibilityLabel="Obowiązuje od"
        style={styles.input}
        value={month}
        onChangeText={(v) => {
          setMonth(v);
          setSaved(false);
        }}
        placeholder="2026-11"
      />
      {effective ? (
        <Text style={styles.hint}>
          Dla wybranego miesiąca obowiązuje wersja od {effective.effectiveFrom}.
          Nowa wersja nie zmienia wcześniejszych miesięcy.
        </Text>
      ) : (
        <Text style={styles.hint}>
          Brak wcześniejszych ustawień. Uzupełnij dane początkowe.
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={copyPrevious}
        disabled={!effective}
        style={styles.link}
      >
        <Text style={styles.action}>
          Skopiuj stałe dane (bez składek i VAT)
        </Text>
      </Pressable>
      <Text style={styles.heading}>
        {history.some((s) => s.effectiveFrom === month)
          ? "Zapisana konfiguracja"
          : "Nowa konfiguracja"}
      </Text>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={styles.input}
        keyboardType="decimal-pad"
        value={values[key]}
        onChangeText={(v) => {
          setValues((old) => ({ ...old, [key]: v }));
          setSaved(false);
        }}
        placeholder="0"
      />
      <Text style={styles.hint}>
        Podaj przewidywany przychód roczny po odliczeniu właściwych składek społecznych, np. na podstawie poprzedniego roku. Puste pole lub 0 oznacza domyślny najwyższy próg (powyżej 300 tys. zł). Przy uproszczonej metodzie opłacania składki użyj rzeczywistego przychodu poprzedniego roku, jeśli spełniasz warunki ZUS. Składka podlega rozliczeniu rocznemu.
        Te ustawienia obowiązują od wskazanego miesiąca. Zapłacone składki i VAT
        wprowadza się oddzielnie w danych miesiąca.
      </Text>
      <View style={styles.switchGroup}>
        <View style={styles.switchRow}><Text style={styles.switchLabel}>Aktywna działalność JDG</Text><Switch accessibilityLabel="Aktywna działalność JDG" value={jdgActive} disabled={saving} onValueChange={v=>{setJdgActive(v);setSaved(false);}} trackColor={{true:c.accent,false:c.border}}/></View>
        <View style={styles.switchRow}><Text style={styles.switchLabel}>UoP z ubezpieczeniem głównym</Text><Switch accessibilityLabel="UoP z ubezpieczeniem głównym" value={qualifyingUop} disabled={saving} onValueChange={v=>{setQualifyingUop(v);setVoluntarySickness(false);setSaved(false);}} trackColor={{true:c.accent,false:c.border}}/></View>
        <View style={styles.switchRow}><Text style={styles.switchLabel}>Dobrowolne chorobowe</Text><Switch accessibilityLabel="Dobrowolne chorobowe" value={voluntarySickness} disabled={saving||!jdgActive||qualifyingUop} onValueChange={v=>{setVoluntarySickness(v);setSaved(false);}} trackColor={{true:c.accent,false:c.border}}/></View>
      </View>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          disabled={!loaded || saving}
          accessibilityState={{ disabled: !loaded || saving, busy: saving }}
          onPress={() => void submit()}
          style={[styles.save, (!loaded || saving) && styles.disabled]}
        >
          <Text style={styles.saveText}>
            {saving
              ? "Zapisywanie…"
              : onSaved
                ? "Zapisz i kontynuuj"
                : `Zapisz od ${month}`}
          </Text>
        </Pressable>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {saved ? (
        <Text accessibilityRole="alert">Zapisano nową wersję ustawień.</Text>
      ) : null}
      <Text style={styles.heading}>Historia ustawień</Text>
      {history.length ? (
        history.map((v) => (
          <View key={v.effectiveFrom} style={styles.historyRow}><Text style={styles.label}>Od {v.effectiveFrom}</Text><Text style={styles.hint}>12% · VAT miesięczny · {v.qualifyingUop ? "UoP + JDG" : "JDG"}</Text></View>
        ))
      ) : (
        <Text style={styles.hint}>Brak zapisanych wersji</Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  container: { gap: 12 },
  switchGroup: { backgroundColor:c.surface, borderRadius:16, paddingHorizontal:12, borderWidth:1, borderColor:c.border },
  switchRow: { flexDirection:"row", alignItems:"center", minHeight:56, gap:12, paddingVertical:6 },
  switchLabel: { flex:1, color:c.text, fontWeight:"600" },
  historyRow: { padding:12, gap:4, backgroundColor:c.surface, borderRadius:12, borderWidth:1, borderColor:c.border },
  heading: { fontSize: 17, fontWeight: "700", color: c.text },
  label: { fontWeight: "600", color: c.text },
  hint: { color: c.secondary, lineHeight: 21 },
  input: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 10,
    padding: 12,
    backgroundColor: c.surface,
  },
  link: { paddingVertical: 12, paddingHorizontal: 8 },
  action: { fontWeight: "700", color: c.accent },
  row: { flexDirection: "row", justifyContent: "space-between" },
  error: { color: c.danger },
  save: {
    minHeight: 48,
    flex: 1,
    padding: 12,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: c.accent,
    borderRadius: 12,
  },
  saveText: { fontWeight: "700", color: c.onAccent },
  disabled: { opacity: 0.5 },
});

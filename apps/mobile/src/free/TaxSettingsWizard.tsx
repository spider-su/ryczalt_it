import { freeColors as c } from "./freePalette";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import {
  loadTaxSettings,
  saveTaxSettings,
  settingsForMonth,
  type TaxSettings,
} from "./taxSettings";

const revenueOptions = [
  { value: "6000000", label: "Do 60 000 zł" },
  { value: "30000000", label: "Powyżej 60 000 zł do 300 000 zł" },
  { value: "0", label: "Powyżej 300 000 zł" },
] as const;
function revenueBand(value: string): string {
  const amount = BigInt(value);
  return amount === 0n || amount > 30000000n ? "0" : amount <= 6000000n ? "6000000" : "30000000";
}
function revenueLabel(value: string): string {
  return revenueOptions.find(option => option.value === revenueBand(value))!.label;
}
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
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
  const [revenue, setRevenue] = useState("0");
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
    setRevenue(existing.priorYearRevenueMinor);
    setJdgActive(existing.jdgActive ?? true);
    setQualifyingUop(existing.qualifyingUop ?? false);
    setVoluntarySickness(existing.voluntarySickness ?? false);
  }, [loaded, history, month]);
  function copyPrevious() {
    if (!effective) return;
    setRevenue(effective.priorYearRevenueMinor);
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
        priorYearRevenueMinor: revenue,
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
          <Text style={styles.hint}>Roczny przychód przyjęty do szacunku ZUS: {revenueLabel(active.priorYearRevenueMinor)}</Text>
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
        JDG • czynny VAT • rozliczenie miesięczne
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
      <Text style={styles.label}>Stawka ryczałtu</Text>
      <View style={styles.switchGroup}>
        <View style={styles.switchRow} accessibilityLabel="12 procent, wybrana stawka ryczałtu">
          <Text style={[styles.radio, styles.radioSelected]}>●</Text>
          <Text style={styles.switchLabel}>12% — usługi IT objęte tą stawką</Text>
        </View>
        <Text style={styles.hint}>Inne stawki nie są jeszcze obsługiwane. Stawka zależy od rodzaju świadczonych usług.</Text>
      </View>
      <Text style={styles.label}>Przewidywany roczny przychód dla ZUS</Text>
      <View accessibilityRole="radiogroup" style={styles.switchGroup}>
        {revenueOptions.map(option => {
          const selected = revenueBand(revenue) === option.value;
          return <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: saving }} disabled={saving} style={styles.switchRow} onPress={() => { if (!selected) setRevenue(option.value); setSaved(false); }}>
            <Text style={[styles.radio, selected && styles.radioSelected]}>{selected ? "●" : "○"}</Text>
            <Text style={styles.switchLabel}>{option.label}</Text>
          </Pressable>;
        })}
      </View>
      <Text style={styles.hint}>
        Wybierz przewidywany roczny przychód po odliczeniu właściwych składek społecznych, np. na podstawie poprzedniego roku. Domyślnie wybieramy najwyższy próg. To szacunek składki zdrowotnej, nie deklaracja rzeczywistego przychodu. Metoda uproszczona wymaga spełnienia warunków ZUS i rozliczenia rocznego.
        Te ustawienia obowiązują od wskazanego miesiąca. Zapłacone składki i VAT
        wprowadza się oddzielnie w danych miesiąca.
      </Text>
      <View style={styles.switchGroup}>
        <View style={styles.switchRow}><Text style={styles.switchLabel}>Aktywna działalność JDG</Text><Switch accessibilityLabel="Aktywna działalność JDG" value={jdgActive} disabled={saving} onValueChange={v=>{setJdgActive(v);setSaved(false);}} trackColor={{true:c.accent,false:c.border}}/></View>
        <Text style={styles.label}>Czy UoP jest Twoim głównym tytułem do ubezpieczeń?</Text>
        <View accessibilityRole="radiogroup">
          {([{ value: false, label: "Nie — JDG jest głównym tytułem do ubezpieczeń" }, { value: true, label: "Tak — UoP z wynagrodzeniem co najmniej minimalnym" }] as const).map(option => (
            <Pressable key={String(option.value)} accessibilityRole="radio" accessibilityState={{ checked: qualifyingUop === option.value, disabled: saving }} disabled={saving} style={styles.switchRow} onPress={() => { if (qualifyingUop !== option.value) { setQualifyingUop(option.value); setVoluntarySickness(false); setSaved(false); } }}>
              <Text style={[styles.radio, qualifyingUop === option.value && styles.radioSelected]}>{qualifyingUop === option.value ? "●" : "○"}</Text>
              <Text style={styles.switchLabel}>{option.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.hint}>Jeśli wynagrodzenie z UoP nie spełnia warunku zwolnienia ze składek społecznych JDG, wybierz pierwszą opcję. Składka zdrowotna JDG nadal obowiązuje.</Text>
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
  radio: { fontSize: 22, color: c.secondary },
  radioSelected: { color: c.accent },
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

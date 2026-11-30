import { freeColors as c } from "./freePalette";
import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { loadMonthlyTaxFacts, saveMonthlyTaxFacts } from "./monthlyTaxFacts";

function minor(value: string): string {
  const clean = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean))
    throw new Error("Wprowadź potwierdzoną kwotę PLN (lub 0)");
  const [whole, cents = ""] = clean.split(".");
  return (BigInt(whole!) * 100n + BigInt(cents.padEnd(2, "0"))).toString();
}
function display(value: string): string {
  const n = BigInt(value);
  return `${n / 100n},${(n % 100n).toString().padStart(2, "0")}`;
}
export function MonthlyTaxFactsEditor({
  nip,
  month,
  onSaved,
}: {
  nip: string;
  month: string;
  onSaved: () => void;
}) {
  const [vat, setVat] = useState("");
  const [social, setSocial] = useState("");
  const [health, setHealth] = useState("");
  const [revenue, setRevenue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let live = true;
    setVat(month === "2026-01" ? "0,00" : "");
    setSocial("");
    setHealth("");
    setRevenue("");
    setSaved(false);
    setError(null);
    void loadMonthlyTaxFacts(nip, month)
      .then((f) => {
        if (live && f) {
          setVat(display(f.openingVatMinor));
          setSocial(display(f.paidZusSocialMinor));
          setHealth(display(f.paidZusHealthMinor));
          setRevenue(f.confirmedRevenueMinor === undefined ? "" : display(f.confirmedRevenueMinor));
        }
      })
      .catch((e) => {
        if (live) setError(e instanceof Error ? e.message : "Błąd odczytu");
      });
    return () => {
      live = false;
    };
  }, [nip, month]);
  async function save() {
    setError(null);
    setSaved(false);
    try {
      await saveMonthlyTaxFacts(nip, {
        month,
        openingVatMinor: minor(vat),
        paidZusSocialMinor: minor(social),
        paidZusHealthMinor: minor(health),
        ...(revenue.trim() ? { confirmedRevenueMinor: minor(revenue) } : {}),
      });
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nie można zapisać danych");
    }
  }
  return (
    <View style={{ gap: 10, marginTop: 20 }}>
      <Text style={{ fontWeight: "700", fontSize: 17 }}>
        Dane księgowe miesiąca
      </Text>
      <Text>
        Te kwoty dotyczą tylko wskazanego miesiąca. Nie są kopiowane na następne
        okresy.
      </Text>
      <Text>Okres: {month}</Text>
      <Text>Potwierdzony całkowity przychód ryczałtu 12% (PLN, opcjonalnie)</Text>
      <Text>
        Tylko jeśli KSeF nie obejmuje wszystkich przychodów, np. przed obowiązkowym KSeF.
        Wpisz pełną kwotę netto z ewidencji przychodów, łącznie z KSeF, przed odliczeniami.
        Nie wpisuj dodatkowej kwoty. Nie tworzy to faktury ani nie zmienia VAT.
        Po korekcie sprawdź tę wartość ponownie. Puste pole oznacza wyliczenie wyłącznie z KSeF.
      </Text>
      <TextInput
        accessibilityLabel="Potwierdzony całkowity przychód"
        value={revenue}
        onChangeText={setRevenue}
        keyboardType="decimal-pad"
        style={{
          borderWidth: 1, borderColor: c.border, backgroundColor: c.surface,
          borderRadius: 12, padding: 10, minHeight: 48,
        }}
      />
      <Text>Saldo VAT do przeniesienia (PLN)</Text>
      {month === "2026-01" ? (
        <Text>Stan początkowy 2026: 0 PLN (bez salda z 2025).</Text>
      ) : null}
      <TextInput
        accessibilityLabel="Saldo VAT"
        value={vat}
        onChangeText={setVat}
        keyboardType="decimal-pad"
        style={{
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface,
          borderRadius: 12,
          padding: 10,
          minHeight: 48,
        }}
      />
      <Text>Zapłacone składki społeczne w miesiącu (PLN)</Text>
      <TextInput
        accessibilityLabel="Składki społeczne"
        value={social}
        onChangeText={setSocial}
        keyboardType="decimal-pad"
        style={{
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface,
          borderRadius: 12,
          padding: 10,
          minHeight: 48,
        }}
      />
      <Text>Zapłacona składka zdrowotna w miesiącu (PLN)</Text>
      <TextInput
        accessibilityLabel="Składka zdrowotna"
        value={health}
        onChangeText={setHealth}
        keyboardType="decimal-pad"
        style={{
          borderWidth: 1,
          borderColor: c.border,
          backgroundColor: c.surface,
          borderRadius: 12,
          padding: 10,
          minHeight: 48,
        }}
      />
      <Text>
        Puste pole oznacza brak danych, nie zero. Wpisz 0 tylko po
        potwierdzeniu.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void save()}
        style={{ padding: 14, backgroundColor: c.accentSoft, borderRadius: 8 }}
      >
        <Text style={{ color: c.accent, fontWeight: "700" }}>
          Zapisz dane miesiąca
        </Text>
      </Pressable>
      {error ? (
        <Text accessibilityRole="alert" style={{ color: c.danger }}>
          {error}
        </Text>
      ) : null}
      {saved ? (
        <Text accessibilityRole="alert">Zapisano dane dla {month}</Text>
      ) : null}
    </View>
  );
}

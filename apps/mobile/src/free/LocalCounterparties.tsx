import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import {
  BackHandler,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { FreeListRow } from "./FreeListRow";
import { freeColors as c } from "./freePalette";
import type { EffectiveInvoice } from "./effectiveInvoices";
import type { InvoiceDirection } from "./invoiceLedger";
import {
  counterpartyCurrencyTotals,
  invoiceCounterparty,
  localCounterparties,
} from "./counterpartyDirectory";
import { formatMinorUnitsSummary as formatMinorUnits } from "../utils/money";

type Props = {
  invoices: readonly EffectiveInvoice[];
  missingBuyerIdentity: boolean;
  active: boolean;
  focus: ReturnType<typeof invoiceCounterparty>;
  onInvoices: () => void;
  onSupplierRules: (nip: string) => void;
};

export function LocalCounterparties({
  invoices,
  missingBuyerIdentity,
  active,
  focus,
  onInvoices,
  onSupplierRules,
}: Props) {
  const [direction, setDirection] = useState<InvoiceDirection>("issued");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [document, setDocument] = useState<string | null>(null);
  useEffect(() => {
    if (!focus) return;
    setDirection(focus.direction);
    setSelected(focus.id);
    setDocument(null);
  }, [focus]);
  const groups = useMemo(
    () => localCounterparties(invoices, direction),
    [invoices, direction],
  );
  const party = groups.find((group) => group.id === selected);
  const selectedTotals = useMemo(
    () => counterpartyCurrencyTotals(party?.invoices ?? []),
    [party],
  );
  const totalForVisibleParties = useMemo(
    () => counterpartyCurrencyTotals(groups.flatMap(group => group.invoices)),
    [groups],
  );
  const displayTotals = (totals: ReturnType<typeof counterpartyCurrencyTotals>, kind: "gross" | "net" = "gross") =>
    totals.length
      ? totals.map(total => formatMinorUnits(kind === "gross" ? total.grossMinor : total.netMinor, total.currency)).join(" · ")
      : "—";
  const displayAverage = (totals: ReturnType<typeof counterpartyCurrencyTotals>) =>
    totals.length
      ? totals.map(total => formatMinorUnits(total.averageGrossMinor, total.currency)).join(" · ")
      : "—";
  const invoice = party?.invoices.find((item) => item.ksefId === document);

  useEffect(() => {
    if (!active || !selected) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (document) setDocument(null);
        else setSelected(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [active, selected, document]);

  const search = query.trim().toLocaleLowerCase("pl");
  const searchNip = search.replace(/[\s-]/g, "");
  const matches = groups.filter(
    ({ name, nip }) =>
      !search ||
      name?.toLocaleLowerCase("pl").includes(search) ||
      (searchNip && nip?.includes(searchNip)),
  );
  const missingBuyer = direction === "issued" && missingBuyerIdentity;
  const empty = search
    ? "Brak wyników wyszukiwania."
    : direction === "issued"
      ? "Brak rozpoznanych klientów."
      : "Brak rozpoznanych dostawców.";

  if (party) {
    if (invoice) {
      return (
        <FlatList
          key={invoice.ksefId}
          data={
            [
              ["Netto", invoice.netMinor],
              ["VAT", invoice.vatMinor],
              ["Brutto", invoice.grossMinor],
            ] as const
          }
          keyExtractor={([label]) => label}
          contentContainerStyle={styles.content}
          ListHeaderComponent={
            <View style={styles.stack}>
              <Back
                label={party.name ?? party.nip ?? "Kontrahent"}
                onPress={() => setDocument(null)}
              />
              <Text accessibilityRole="header" style={styles.heading}>
                {invoice.invoiceNumber ?? "Faktura"}
              </Text>
              <Text style={styles.muted}>
                {invoice.issueDate}
                {invoice.correctionCount > 0 ? " · Kwoty po korektach" : ""}
              </Text>
              <Text selectable style={styles.muted}>
                KSeF: {invoice.ksefId}
              </Text>
              {invoice.lastCorrectionDate ? (
                <Text selectable style={styles.muted}>
                  Ostatnia korekta: {invoice.lastCorrectionDate} · KSeF:{" "}
                  {invoice.lastDocumentKsefId}
                </Text>
              ) : null}
            </View>
          }
          renderItem={({ item: [label, minor] }) => (
            <View style={styles.amountRow}>
              <Text style={styles.amount}>{label}</Text>
              <Text style={styles.amount}>
                {formatMinorUnits(minor, invoice.currency)}
              </Text>
            </View>
          )}
        />
      );
    }
    return (
      <FlatList
        key={party.id}
        data={party.invoices}
        keyExtractor={(item) => item.ksefId}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.stack}>
            <Back label="Kontrahenci" onPress={() => setSelected(null)} />
            <Text accessibilityRole="header" style={styles.heading}>
              {party.name ?? party.nip}
            </Text>
            <Text style={styles.muted}>
              {party.nip
                ? `NIP ${party.nip}`
                : "Brak NIP w zapisanym dokumencie"}
            </Text>
            <Text style={styles.sectionTitle}>
              Suma brutto po korektach · od 01.2026
            </Text>
            <Text style={styles.amount}>{displayTotals(selectedTotals)}</Text>
            <Text style={styles.muted}>Suma netto: {displayTotals(selectedTotals, "net")}</Text>
            <Text style={styles.muted}>Średnia faktura brutto: {displayAverage(selectedTotals)}</Text>
            <Text style={styles.muted}>
              {party.invoices.length} faktur · zapisane dokumenty KSeF, bez nierozstrzygniętych korekt
            </Text>
            {direction === "received" && party.nip ? (
              <FreeListRow
                icon="options-outline"
                title="Reguła odliczania VAT"
                onPress={() => {
                  if (party.nip) onSupplierRules(party.nip);
                }}
              />
            ) : null}
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Historia faktur
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <FreeListRow
            icon="document-text-outline"
            title={item.invoiceNumber ?? "Faktura"}
            subtitle={`${item.issueDate} · ${formatMinorUnits(item.grossMinor, item.currency)}${item.correctionCount > 0 ? " · Po korekcie" : ""}`}
            onPress={() => setDocument(item.ksefId)}
          />
        )}
      />
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.controls}>
        <Text accessibilityRole="header" style={styles.heading}>
          Kontrahenci
        </Text>
        <Text style={styles.muted}>
          Z zapisanych faktur KSeF · od stycznia 2026
        </Text>
        <Text style={styles.sectionTitle}>
          {direction === "issued" ? "Łącznie wystawiono" : "Łącznie otrzymano"} · brutto po korektach
        </Text>
        <Text style={styles.amount}>{displayTotals(totalForVisibleParties)}</Text>
        <Text style={styles.muted}>Średnia faktura brutto: {displayAverage(totalForVisibleParties)}</Text>
        <Text style={styles.muted}>
          {direction === "issued" ? "Rozpoznani klienci" : "Rozpoznani dostawcy"} · bez faktur nieprzypisanych i niekompletnych
        </Text>
        <View style={styles.segments}>
          {(
            [
              ["issued", "Klienci"],
              ["received", "Dostawcy"],
            ] as const
          ).map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: direction === value }}
              style={[styles.segment, direction === value && styles.selected]}
              onPress={() => setDirection(value)}
            >
              <Text
                style={[
                  styles.sectionTitle,
                  direction === value && styles.accent,
                ]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.search}>
          <Ionicons
            name="search-outline"
            size={20}
            color={c.secondary}
            accessible={false}
          />
          <TextInput
            accessibilityLabel="Szukaj po nazwie lub NIP"
            placeholder="Szukaj po nazwie lub NIP"
            placeholderTextColor={c.secondary}
            autoCorrect={false}
            value={query}
            onChangeText={setQuery}
            style={styles.input}
          />
          {query ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Wyczyść wyszukiwanie"
              style={styles.clear}
              onPress={() => setQuery("")}
            >
              <Ionicons
                name="close-circle-outline"
                size={20}
                color={c.secondary}
                accessible={false}
              />
            </Pressable>
          ) : null}
        </View>
      </View>
      <FlatList
        data={matches}
        contentContainerStyle={styles.content}
        keyExtractor={(group) => group.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          missingBuyer ? (
            <FreeListRow
              icon="sync-outline"
              title="Uzupełnij dane klientów"
              subtitle="Synchronizuj starsze faktury w zakładce Faktury."
              onPress={onInvoices}
            />
          ) : null
        }
        ListEmptyComponent={<Text style={styles.muted}>{empty}</Text>}
        renderItem={({ item }) => (
          <FreeListRow
            icon={
              direction === "issued" ? "person-outline" : "business-outline"
            }
            title={item.name ?? item.nip ?? "Kontrahent"}
            subtitle={`${item.nip ? `NIP ${item.nip}` : "Brak NIP"} · Faktury: ${item.invoices.length} · Brutto: ${displayTotals(counterpartyCurrencyTotals(item.invoices))} · Średnia: ${displayAverage(counterpartyCurrencyTotals(item.invoices))}`}
            onPress={() => {
              setSelected(item.id);
              setDocument(null);
            }}
          />
        )}
      />
    </View>
  );
}

function Back({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.back}>
      <Ionicons
        name="chevron-back"
        size={18}
        color={c.accent}
        accessible={false}
      />
      <Text style={styles.accent}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  controls: { gap: 9, padding: 16, paddingBottom: 4 },
  content: { gap: 9, padding: 16, paddingBottom: 24 },
  stack: { gap: 8, paddingBottom: 6 },
  heading: { fontSize: 26, fontWeight: "700", color: c.text },
  sectionTitle: { fontWeight: "700", color: c.text },
  muted: { color: c.secondary },
  accent: { color: c.accent, fontWeight: "700", flexShrink: 1 },
  segments: { flexDirection: "row", gap: 8 },
  segment: {
    flex: 1,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    padding: 8,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 10,
    backgroundColor: c.surface,
  },
  selected: { backgroundColor: c.accentSoft, borderColor: c.accent },
  search: {
    paddingLeft: 10,
    paddingRight: 3,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 10,
    backgroundColor: c.surface,
  },
  input: {
    flex: 1,
    minHeight: 48,
    color: c.text,
    paddingVertical: 8,
    fontSize: 16,
  },
  clear: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  back: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
  },
  amountRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: 12,
    borderRadius: 10,
    backgroundColor: c.surface,
  },
  amount: {
    color: c.text,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    flexShrink: 1,
  },
});

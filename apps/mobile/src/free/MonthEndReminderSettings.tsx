import { useEffect, useState } from "react";
import { AppState, Linking, Platform, Switch, Text, View } from "react-native";
import * as FS from "expo-file-system/legacy";
import * as Notifications from "expo-notifications";
import { localTaxReminderDates } from "./taxDeadlines";
import { loadObligationMarks } from "./monthlyPaymentStatus";
import { MONTH_END_REMINDER_KIND as KIND, monthEndReminderDates } from "./monthEndReminderDates";
import { FreeListRow } from "./FreeListRow";
import { freeColors as c } from "./freePalette";

const CHANNEL = "month-end-invoices";
function preferencePath(nip: string): string {
  if (!/^\d{10}$/.test(nip) || !FS.documentDirectory) throw new Error("Invalid reminder profile");
  return FS.documentDirectory + "RyczaltIT/" + nip + "/month-end-reminder.json";
}
const reminderKeys=["invoices","pit","vat","zus"] as const;
type ReminderKey=typeof reminderKeys[number];
type Preferences=Record<ReminderKey,boolean>;
const allPreferences=(enabled:boolean):Preferences=>({invoices:enabled,pit:enabled,vat:enabled,zus:enabled});
async function enabledFor(nip: string): Promise<Preferences> {
  const file = preferencePath(nip);
  if (!(await FS.getInfoAsync(file)).exists) return allPreferences(false);
  const value = JSON.parse(await FS.readAsStringAsync(file)) as {enabled?: unknown; preferences?: Partial<Preferences>};
  const legacy=allPreferences(value.enabled===true);
  for(const key of reminderKeys) if(typeof value.preferences?.[key]==="boolean") legacy[key]=value.preferences[key]!;
  return legacy;
}
async function savePreference(nip: string, preferences: Preferences): Promise<void> {
  const file = preferencePath(nip);
  await FS.makeDirectoryAsync(file.slice(0,file.lastIndexOf("/")+1), {intermediates:true});
  await FS.writeAsStringAsync(file+".tmp",JSON.stringify({enabled:reminderKeys.some(key=>preferences[key]),preferences}));
  await FS.moveAsync({from:file+".tmp",to:file});
}
let pending: Promise<void> = Promise.resolve();
function serialize(action: () => Promise<void>): Promise<void> {
  const result = pending.then(action);
  pending = result.catch(() => undefined);
  return result;
}
async function reconcile(nip: string | null): Promise<void> {
  if (Platform.OS !== "android") return;
  const preferences = nip !== null ? await enabledFor(nip) : allPreferences(false);
  const granted = reminderKeys.some(key=>preferences[key]) && (await Notifications.getPermissionsAsync()).granted;
  const desired = new Map(granted && nip && preferences.invoices ? monthEndReminderDates().map(({month,date}) => [
    KIND+":"+nip+":"+month+":"+date.getTime(), date
  ] as const) : []);
    if(granted && nip){
    for(const {month,key,date} of localTaxReminderDates()){
      const marks=await loadObligationMarks(nip,month);
      if(preferences[key]&&marks[key]===undefined) desired.set(KIND+":"+nip+":"+month+":"+key+":"+date.getTime(),date);
    }
  }
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  const kept = new Set<string>();
  for (const notification of existing) {
    if (notification.content.data?.kind !== KIND) continue;
    if (!desired.has(notification.identifier) || kept.has(notification.identifier))
      await Notifications.cancelScheduledNotificationAsync(notification.identifier);
    else kept.add(notification.identifier);
  }
  if (!desired.size) return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {name:"Koniec miesiąca",importance:Notifications.AndroidImportance.DEFAULT});
  for (const [identifier,date] of desired) {
    if (kept.has(identifier)) continue;
    const key=identifier.split(":")[3];
    const payment=key==="pit"||key==="vat"||key==="zus";
    await Notifications.scheduleNotificationAsync({
      identifier,
      content:{title:payment?"Ryczałt IT — termin rozliczenia":"Ryczałt IT — koniec miesiąca",body:payment?"Sprawdź płatność "+key.toUpperCase()+" za "+identifier.split(":")[2]+". Termin za 3 dni.":"Wystaw faktury sprzedaży, sprawdź KSeF i zweryfikuj szacunki PIT, VAT i ZUS.",data:{kind:KIND}},
      trigger:{type:Notifications.SchedulableTriggerInputTypes.DATE,date,channelId:CHANNEL}
    });
  }
}
export function reconcileMonthEndReminders(nip: string | null): Promise<void> {
  return serialize(() => reconcile(nip));
}
async function changePreference(nip: string, preferences: Preferences, requestPermission: boolean) {
  return serialize(async () => {
    await savePreference(nip, preferences);
    if (requestPermission) {
      await Notifications.setNotificationChannelAsync(CHANNEL, { name: "Koniec miesiąca", importance: Notifications.AndroidImportance.DEFAULT });
      const permission = await Notifications.getPermissionsAsync();
      if (!permission.granted && permission.canAskAgain) await Notifications.requestPermissionsAsync();
    }
    await reconcile(nip);
  });
}

async function deviceSchedule(nip: string) {
  if (Platform.OS !== "android") return null;
  const { granted } = await Notifications.getPermissionsAsync();
  if (!granted) return { granted, entries: [] };
  const prefix = KIND + ":" + nip + ":";
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const entries = scheduled
    .filter(notification => notification.identifier.startsWith(prefix))
    .map(notification => {
      const parts = notification.identifier.split(":");
      const date = new Date(Number(parts.at(-1)));
      const label = parts.length === 5 && parts[3] === "pit" ? "Ryczałt" :
        parts.length === 5 ? parts[3]?.toUpperCase() ?? "Rozliczenie" : "Faktury";
      return { date, label };
    })
    .filter(entry => entry.date.getTime() > Date.now())
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .slice(0, 4)
    .map(entry => `${entry.label} · ${entry.date.toLocaleString("pl-PL", { dateStyle: "medium", timeStyle: "short" })}`);
  return { granted, entries };
}

export function MonthEndReminderSettings({ nip }: { nip: string }) {
  const [enabled, setEnabled] = useState<Preferences>(allPreferences(false));
  const [schedule, setSchedule] = useState<Awaited<ReturnType<typeof deviceSchedule>>>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const refresh = () => Promise.all([enabledFor(nip), deviceSchedule(nip)])
      .then(([preferences, current]) => {
        if (live) {
          setEnabled(preferences);
          setSchedule(current);
        }
      })
      .catch(() => {
        if (live) setError("Nie można odczytać ustawień przypomnień.");
      })
      .finally(() => { if (live) setBusy(false); });
    void refresh();
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") void refresh();
    });
    return () => { live = false; subscription.remove(); };
  }, [nip]);

  async function toggle(key: ReminderKey, value: boolean) {
    setBusy(true);
    setError(null);
    const next = { ...enabled, [key]: value };
    try {
      await changePreference(nip, next, value);
      setEnabled(next);
      setSchedule(await deviceSchedule(nip));
    } catch {
      const saved = await enabledFor(nip).catch(() => null);
      if (saved) setEnabled(saved);
      setError("Nie można zaktualizować harmonogramu powiadomień. Sprawdź ustawienia.");
    } finally {
      setBusy(false);
    }
  }

  return <View style={{gap:12}}>
    <Text accessibilityRole="header" style={{color:c.text,fontWeight:"700",fontSize:18}}>Przypomnienia</Text>
    <Text style={{color:c.secondary}}>Wybierz, o czym przypominać. Wystawienie faktur: ostatni dzień miesiąca o 09:00. Rozliczenia: trzy dni przed terminem.</Text>
    {Platform.OS !== "android" ?
      <Text style={{color:c.secondary}}>Powiadomienia z tego ekranu są dostępne na Androidzie.</Text> :
      schedule === null ? <Text style={{color:c.secondary}}>Sprawdzanie dostępu do powiadomień…</Text> :
      schedule.granted ? <Text style={{color:c.secondary}}>Android zezwala na powiadomienia.</Text> :
      <FreeListRow icon="notifications-off-outline" title="Android nie zezwala na powiadomienia"
        subtitle="Możesz zapisać preferencje. Aby otrzymywać przypomnienia, sprawdź ustawienia systemu."
        onPress={() => void Linking.openSettings().catch(() => setError("Nie można otworzyć ustawień Androida."))} />}
    <View style={{padding:12,backgroundColor:c.surface,borderRadius:16,borderWidth:1,borderColor:c.border}}>
      {(["Wystawienie faktur","Ryczałt","VAT","ZUS"] as const).map((label,i)=>{const key=reminderKeys[i]!;return <View key={key} style={{flexDirection:"row",alignItems:"center",gap:12,minHeight:56}}><View style={{flex:1}}><Text style={{color:c.text,fontWeight:"600"}}>{label}</Text><Text style={{color:c.secondary,fontSize:12}}>{key==="invoices"?"Ostatni dzień miesiąca · 09:00":"3 dni przed terminem"}</Text></View><Switch accessibilityLabel={label} value={enabled[key]} disabled={busy||Platform.OS!=="android"} onValueChange={v=>void toggle(key,v)} trackColor={{true:c.accent,false:c.border}}/></View>;})}
    </View>
    <Text style={{color:c.text,fontWeight:"700",fontSize:17}}>Najbliższe powiadomienia</Text>
    {schedule?.entries.length
      ? schedule.entries.map(label => <Text key={label} style={{color:c.text,paddingVertical:6}}>{label}</Text>)
      : <Text style={{color:c.secondary}}>{schedule === null && Platform.OS === "android" ? "Harmonogram niedostępny." : "Brak zaplanowanych powiadomień."}</Text>}
    {error?<Text accessibilityRole="alert" style={{color:c.danger}}>{error}</Text>:null}
  </View>;
}

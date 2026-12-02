import { useEffect, useState } from "react";
import { Platform, Switch, Text, View } from "react-native";
import * as FS from "expo-file-system/legacy";
import * as Notifications from "expo-notifications";
import { localTaxReminderDates } from "./taxDeadlines";
import { loadObligationMarks } from "./monthlyPaymentStatus";
import { monthEndReminderDates } from "./monthEndReminderDates";
import { freeColors as c } from "./freePalette";

const KIND = "ryczalt-it-month-end";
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
async function changePreference(nip: string, preferences: Preferences): Promise<void> {
  return serialize(async () => {
    if (reminderKeys.some(key=>preferences[key])) {
      await Notifications.setNotificationChannelAsync(CHANNEL,{name:"Koniec miesiąca",importance:Notifications.AndroidImportance.DEFAULT});
      let permission = await Notifications.getPermissionsAsync();
      if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
      if (!permission.granted) throw new Error("Zezwól na powiadomienia w ustawieniach Androida.");
    }
    await savePreference(nip,preferences);
    await reconcile(nip);
  });
}
export function MonthEndReminderSettings({nip}:{nip:string}) {
  const [enabled,setEnabled] = useState<Preferences>(allPreferences(false));
  const [upcoming,setUpcoming]=useState<string[]>([]);
  async function refreshUpcoming(){
    if(Platform.OS!=="android")return;
    const scheduled=await Notifications.getAllScheduledNotificationsAsync();
    const prefix=KIND+":"+nip+":";
    const entries=scheduled.filter(n=>n.identifier.startsWith(prefix)).map(n=>{const parts=n.identifier.split(":");return {date:new Date(Number(parts[parts.length-1])),label:parts.length===5?parts[3]?.toUpperCase():"Faktury"};}).filter(n=>Number.isFinite(n.date.getTime())&&n.date.getTime()>Date.now()).sort((a,b)=>a.date.getTime()-b.date.getTime()).slice(0,4);
    setUpcoming(entries.map(n=>n.label+" · "+n.date.toLocaleDateString("pl-PL")));
  }
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState<string|null>(null);
  useEffect(() => {
    let live = true;
    void enabledFor(nip).then(value=>{if(live){setEnabled(value);void refreshUpcoming().catch(()=>undefined);}})
      .catch(()=>{if(live)setError("Nie można odczytać ustawień przypomnienia.");})
      .finally(()=>{if(live)setBusy(false);});
    return ()=>{live=false;};
  },[nip]);
  async function toggle(key:ReminderKey,value:boolean) {
    setBusy(true);setError(null);
    try { const next={...enabled,[key]:value};await changePreference(nip,next);setEnabled(next);await refreshUpcoming(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Nie można ustawić przypomnienia."); }
    finally { setBusy(false); }
  }
  return <View style={{gap:12}}>
    <Text style={{color:c.text,fontWeight:"700",fontSize:18}}>Przypomnienie o fakturach</Text>
    <Text style={{color:c.secondary}}>Ostatni dzień każdego miesiąca o 09:00 (czas lokalny urządzenia). Powiadomienie przypomina o wystawieniu faktur sprzedaży i sprawdzeniu rozliczeń. Nie wystawia faktur automatycznie. Dodatkowo przypomina o sprawdzeniu PIT, VAT i ZUS trzy dni przed terminem płatności.</Text>
    <View style={{padding:12,backgroundColor:c.surface,borderRadius:16,borderWidth:1,borderColor:c.border}}>
      {(["Wystawienie faktur","Ryczałt","VAT","ZUS"] as const).map((label,i)=>{const key=reminderKeys[i]!;return <View key={key} style={{flexDirection:"row",alignItems:"center",gap:12,minHeight:56}}><View style={{flex:1}}><Text style={{color:c.text,fontWeight:"600"}}>{label}</Text><Text style={{color:c.secondary,fontSize:12}}>{key==="invoices"?"Ostatni dzień miesiąca · 09:00":"3 dni przed terminem"}</Text></View><Switch accessibilityLabel={label} value={enabled[key]} disabled={busy||Platform.OS!=="android"} onValueChange={v=>void toggle(key,v)} trackColor={{true:c.accent,false:c.border}}/></View>;})}
    </View>
    <Text style={{color:c.text,fontWeight:"700",fontSize:17}}>Najbliższe powiadomienia</Text>
    {upcoming.length?upcoming.map((label,i)=><Text key={label+i} style={{color:c.text,paddingVertical:6}}>{label}</Text>):<Text style={{color:c.secondary}}>Brak zaplanowanych powiadomień.</Text>}
    {error?<Text accessibilityRole="alert" style={{color:c.danger}}>{error}</Text>:null}
  </View>;
}

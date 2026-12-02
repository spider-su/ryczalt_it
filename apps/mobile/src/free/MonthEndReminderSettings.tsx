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
async function enabledFor(nip: string): Promise<boolean> {
  const file = preferencePath(nip);
  if (!(await FS.getInfoAsync(file)).exists) return false;
  const value = JSON.parse(await FS.readAsStringAsync(file)) as {enabled?: unknown};
  return value.enabled === true;
}
async function savePreference(nip: string, enabled: boolean): Promise<void> {
  const file = preferencePath(nip);
  await FS.makeDirectoryAsync(file.slice(0,file.lastIndexOf("/")+1), {intermediates:true});
  await FS.writeAsStringAsync(file+".tmp",JSON.stringify({enabled}));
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
  const enabled = nip !== null && await enabledFor(nip);
  const granted = enabled && (await Notifications.getPermissionsAsync()).granted;
  const desired = new Map(granted && nip ? monthEndReminderDates().map(({month,date}) => [
    KIND+":"+nip+":"+month+":"+date.getTime(), date
  ] as const) : []);
    if(granted && nip){
    for(const {month,key,date} of localTaxReminderDates()){
      const marks=await loadObligationMarks(nip,month);
      if(marks[key]===undefined) desired.set(KIND+":"+nip+":"+month+":"+key+":"+date.getTime(),date);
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
async function changePreference(nip: string, enabled: boolean): Promise<void> {
  return serialize(async () => {
    if (enabled) {
      await Notifications.setNotificationChannelAsync(CHANNEL,{name:"Koniec miesiąca",importance:Notifications.AndroidImportance.DEFAULT});
      let permission = await Notifications.getPermissionsAsync();
      if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
      if (!permission.granted) throw new Error("Zezwól na powiadomienia w ustawieniach Androida.");
    }
    await savePreference(nip,enabled);
    await reconcile(nip);
  });
}
export function MonthEndReminderSettings({nip}:{nip:string}) {
  const [enabled,setEnabled] = useState(false);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState<string|null>(null);
  useEffect(() => {
    let live = true;
    void enabledFor(nip).then(value=>{if(live)setEnabled(value);})
      .catch(()=>{if(live)setError("Nie można odczytać ustawień przypomnienia.");})
      .finally(()=>{if(live)setBusy(false);});
    return ()=>{live=false;};
  },[nip]);
  async function toggle() {
    setBusy(true);setError(null);
    try { await changePreference(nip,!enabled);setEnabled(!enabled); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Nie można ustawić przypomnienia."); }
    finally { setBusy(false); }
  }
  return <View style={{gap:12}}>
    <Text style={{color:c.text,fontWeight:"700",fontSize:18}}>Przypomnienie o fakturach</Text>
    <Text style={{color:c.secondary}}>Ostatni dzień każdego miesiąca o 09:00 (czas lokalny urządzenia). Powiadomienie przypomina o wystawieniu faktur sprzedaży i sprawdzeniu rozliczeń. Nie wystawia faktur automatycznie. Dodatkowo przypomina o sprawdzeniu PIT, VAT i ZUS trzy dni przed terminem płatności.</Text>
    <View style={{flexDirection:"row",alignItems:"center",gap:12,padding:16,backgroundColor:c.surface,borderRadius:16,borderWidth:1,borderColor:c.border}}><Text style={{flex:1,color:c.text,fontWeight:"600"}}>Powiadomienia lokalne</Text><Switch accessibilityLabel="Powiadomienia lokalne" value={enabled} disabled={busy||Platform.OS!=="android"} onValueChange={()=>void toggle()} trackColor={{true:c.accent,false:c.border}}/></View>
    {error?<Text accessibilityRole="alert" style={{color:c.danger}}>{error}</Text>:null}
  </View>;
}

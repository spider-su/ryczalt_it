import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { companyRevision, serializeCompanyWrite } from "./companyWrites";
import { freeColors as c } from "./freePalette";
import { loadCompany } from "./localCompany";
import { inferMonthPaid, loadObligationMarks, saveObligationMarks, loadMonthPaymentMark, type ObligationMarks, type ObligationKey, type MonthLiability } from "./monthlyPaymentStatus";
import { taxDeadline } from "./taxDeadlines";
import { reconcileMonthEndReminders } from "./MonthEndReminderSettings";
import { formatMinorUnitsSummary as money } from "../utils/money";
type Props={nip:string;month:string;currentMonth:string;summaryOnly?:boolean;onChanged?:()=>void;liability?:MonthLiability;beforeCorrections?:MonthLiability};
const keys=["pit","vat","zus"] as const;
export function MonthPaymentStatus({nip,month,currentMonth,summaryOnly,onChanged,liability,beforeCorrections}:Props){
 const [marks,setMarks]=useState<ObligationMarks|null>(null);
 const [legacy,setLegacy]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const writing=useRef(false);
 useEffect(()=>{
  let live=true;
  void Promise.all([loadObligationMarks(nip,month),loadMonthPaymentMark(nip,month)]).then(([value,old])=>{
   if(live){setMarks(value);setLegacy(Boolean(old&&!old.liability));}
  }).catch(()=>{if(live)setError("Nie można odczytać płatności.");});
  return()=>{live=false;};
 },[nip,month]);
 async function toggle(key:ObligationKey){
  if(writing.current||!marks)return;
  const amount=liability?.[key];
  if(marks[key]===undefined&&amount===undefined)return;
  writing.current=true;setBusy(true);setError(null);
  const revision=companyRevision();
  try{
   const next=await serializeCompanyWrite(async()=>{
    if(companyRevision()!==revision||(await loadCompany())?.nip!==nip)throw Error("Active company changed");
    const updated=await loadObligationMarks(nip,month);
    if(updated[key]!==undefined)delete updated[key];else if(amount!==undefined)updated[key]=amount;
    await saveObligationMarks(nip,month,updated);return updated;
   });setMarks(next);onChanged?.();
   void reconcileMonthEndReminders(nip).catch(()=>undefined);
  }catch{setError("Nie można zapisać płatności.");}finally{writing.current=false;setBusy(false);}
 }
 const inferred=inferMonthPaid(month,currentMonth);
 return <View style={summaryOnly?undefined:styles.card}>
  {!summaryOnly?<Text style={styles.title}>Płatności podatków i składek</Text>:null}
  {marks===null?<Text style={styles.status}>{error??"Wczytywanie płatności…"}</Text>:keys.map(key=>{
   const recorded=marks[key], amount=liability?.[key];
   const baseline=recorded??(inferred?beforeCorrections?.[key]:undefined);
   const delta=baseline!==undefined&&amount!==undefined?BigInt(amount)-BigInt(baseline):0n;
   const status=recorded!==undefined?(delta!==0n?"Kwota zmieniona":amount===undefined?"Potwierdzono — brak bieżącego wyliczenia":"Potwierdzono"):legacy?"Dawne oznaczenie miesiąca":inferred?"Założono opłacenie":"Niepotwierdzona";
   return <View key={key} style={{gap:4}}>
    <Text style={styles.status}>{key.toUpperCase()} · {status} · do {taxDeadline(month,key).toLocaleDateString("pl-PL")}{delta!==0n?" · różnica "+money(delta.toString(),"zł"):""}</Text>
    {!summaryOnly?<Pressable accessibilityRole="button" disabled={busy||(recorded===undefined&&amount===undefined)} onPress={()=>void toggle(key)} style={styles.button}>
      <Text style={styles.buttonText}>{recorded!==undefined?"Cofnij potwierdzenie":"Potwierdź płatność "+key.toUpperCase()}</Text>
    </Pressable>:null}
   </View>;
  })}
  {error&&marks!==null?<Text accessibilityRole="alert" style={styles.status}>{error}</Text>:null}
 </View>;
}
const styles=StyleSheet.create({card:{padding:12,gap:12,borderWidth:1,borderColor:c.border,borderRadius:16,backgroundColor:c.surface},title:{color:c.text,fontWeight:"700",fontSize:16},status:{color:c.secondary},button:{minHeight:44,justifyContent:"center",alignItems:"center",borderRadius:12,backgroundColor:c.accentSoft},buttonText:{color:c.accent,fontWeight:"700"}});

import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { companyRevision, serializeCompanyWrite } from "./companyWrites";
import { freeColors as c } from "./freePalette";
import { loadCompany } from "./localCompany";
import { inferMonthPaid, loadObligationMarks, saveObligationMarks, loadMonthPaymentMark, type ObligationMarks, type MonthLiability } from "./monthlyPaymentStatus";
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
 const allConfirmed=marks!==null&&keys.every(key=>marks[key]!==undefined&&liability?.[key]===marks[key]);
 const complete=liability!==undefined&&keys.every(key=>typeof liability[key]==="string"&&/^\d+$/.test(liability[key]));
 const disabled=busy||marks===null||!complete;
 async function toggleMonth(){
  if(writing.current||!marks||!liability||!complete)return;
  const snapshot={...liability};
  const undo=allConfirmed;
  writing.current=true;setBusy(true);setError(null);
  const revision=companyRevision();
  try{
   const next=await serializeCompanyWrite(async()=>{
    if(companyRevision()!==revision||(await loadCompany())?.nip!==nip)throw Error("Active company changed");
    const updated=await loadObligationMarks(nip,month);
    if(undo){
     if(!keys.every(key=>updated[key]===snapshot[key]))throw Error("Payment status changed");
     for(const key of keys)delete updated[key];
    }else{
     for(const key of keys)updated[key]=snapshot[key];
    }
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
   const confirmed=recorded!==undefined&&delta===0n&&amount!==undefined;
   return <View key={key} style={styles.paymentRow}>
    <View style={styles.paymentCopy}>
      <Text style={styles.title}>{key==="pit"?"Ryczałt":key.toUpperCase()} · {amount===undefined?"—":money(amount,"zł")}</Text>
      <Text style={[styles.status,confirmed&&styles.confirmed]}>{status}</Text>
      <Text style={styles.status}>Do {taxDeadline(month,key).toLocaleDateString("pl-PL")}{delta!==0n?" · różnica "+money(delta.toString(),"zł"):""}</Text>
    </View>

   </View>;
  })}
  {!summaryOnly&&marks!==null?<View style={styles.actions}>
    <Pressable accessibilityRole="button" accessibilityState={{disabled,busy}} disabled={disabled} onPress={()=>void toggleMonth()} style={[styles.button,disabled&&styles.disabled]}>
      <Text style={styles.buttonText}>{allConfirmed?"Cofnij potwierdzenie miesiąca":"Potwierdź wszystkie płatności"}</Text>
    </Pressable>
    {!complete?<Text style={styles.status}>Potwierdzenie wymaga pełnego wyliczenia PIT, VAT i ZUS.</Text>:null}
  </View>:null}
  {error&&marks!==null?<Text accessibilityRole="alert" style={styles.status}>{error}</Text>:null}
 </View>;
}
const styles=StyleSheet.create({
 card:{padding:16,gap:8,borderWidth:1,borderColor:c.border,borderRadius:16,backgroundColor:c.surface},
 title:{color:c.text,fontWeight:"700",fontSize:16},
 status:{color:c.secondary,fontSize:13},
 confirmed:{color:c.success,fontWeight:"600"},
 paymentRow:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:8,paddingVertical:10,borderTopWidth:1,borderTopColor:c.border},
 paymentCopy:{flex:1,minWidth:145,gap:3},
 actions:{gap:6},
 button:{minHeight:48,justifyContent:"center",alignItems:"center",paddingHorizontal:12,borderRadius:12,backgroundColor:c.accentSoft},
 buttonText:{color:c.accent,fontWeight:"700"},disabled:{opacity:0.45}
});

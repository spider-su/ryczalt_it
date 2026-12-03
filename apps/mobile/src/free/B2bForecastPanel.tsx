import {useState} from "react";
import {View,Text,TextInput,Pressable} from "react-native";
import {freeColors as c} from "./freePalette";
import type {TaxSettings} from "./taxSettings";
import {forecastB2b,parseForecastMoney,type RatePeriod} from "./b2bForecast";
import {formatMinorUnitsSummary as money} from "../utils/money";
export function B2bForecastPanel({settings,year}:{settings:TaxSettings|null;year:string}){
 const [period,setPeriod]=useState<RatePeriod>("hourly");
 const [rate,setRate]=useState("180"),[days,setDays]=useState("20"),[hours,setHours]=useState("8"),[cost,setCost]=useState("3000"),[months,setMonths]=useState("12");
 const rateMinor=parseForecastMoney(rate),costMinor=parseForecastMoney(cost);
 const integer=(value:string)=>/^\d{1,2}$/.test(value)?Number(value):NaN;
 const result=settings&&rateMinor!==null&&costMinor!==null?forecastB2b({period,rateMinor,costMinor,workingDays:integer(days),hoursPerDay:integer(hours),months:integer(months)},settings,year):null;
 const field=(label:string,value:string,set:(v:string)=>void)=><View style={{gap:4}}><Text style={{color:c.secondary}}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={set} keyboardType="decimal-pad" style={{borderWidth:1,borderColor:c.border,borderRadius:12,padding:12,minHeight:48,backgroundColor:c.surface,color:c.text}}/></View>;
 return <View style={{gap:12}}>
  <Text style={{color:c.text,fontWeight:"700",fontSize:18}}>Założenia symulacji · {year}</Text>
  <Text style={{color:c.secondary}}>Symulacja niezależna od KSeF. Używa ustawień podatkowych wybranego miesiąca. Zakłada 12% ryczałtu, 23% VAT oraz opłacenie składek według szacunku.</Text>
  <View style={{flexDirection:"row",flexWrap:"wrap",gap:6}}>{([["hourly","Godzina"],["daily","Dzień"],["monthly","Miesiąc"]] as const).map(([key,label])=><Pressable key={key} accessibilityRole="button" accessibilityState={{selected:period===key}} onPress={()=>{setPeriod(key);setRate(key==="hourly"?"180":key==="daily"?"1440":"28800");}} style={{flexGrow:1,padding:10,minHeight:48,justifyContent:"center",borderRadius:12,borderWidth:1,backgroundColor:period===key?c.accentSoft:c.surface,borderColor:period===key?c.accent:c.border}}><Text style={{color:c.text,textAlign:"center"}}>{label}</Text></Pressable>)}</View>
  {field("Stawka netto (PLN)",rate,setRate)}
  {period!=="monthly"?field("Dni robocze po urlopie",days,setDays):null}
  {period==="hourly"?field("Godziny dziennie",hours,setHours):null}
  {field("Koszty miesięczne po odliczeniu VAT",cost,setCost)}
  {field("Liczba takich miesięcy (1–12)",months,setMonths)}
  {result?<><View style={{padding:16,gap:6,backgroundColor:result.remaining<0n?c.dangerSoft:c.successSoft,borderRadius:16}}><Text style={{color:c.secondary}}>Szacunkowo na rękę / miesiąc</Text><Text style={{color:result.remaining<0n?c.danger:c.success,fontSize:32,fontWeight:"800",fontVariant:["tabular-nums"]}}>{money(result.remaining.toString(),"zł")}</Text></View>
   {([["Przychód netto",result.revenue],["Koszty",result.cost],["Ryczałt",result.pit],["ZUS",result.zus],["VAT należny przed odliczeniem",result.outputVat],["Na rękę za wybraną liczbę miesięcy",result.periodTotal]] as const).map(([label,amount])=><View key={label} style={{flexDirection:"row",justifyContent:"space-between",gap:8}}><Text style={{color:c.secondary,flex:1}}>{label}</Text><Text style={{color:c.text,fontWeight:"600"}}>{money(amount.toString(),"zł")}</Text></View>)}
   <Text style={{color:c.secondary}}>VAT należny jest informacyjny; przychód i koszty nie obejmują odzyskiwalnego VAT. Próg zdrowotny: {result.band==="HIGH"?"> 300 000":result.band==="MEDIUM"?"60 000–300 000":"do 60 000"} zł. Bez rocznego rozliczenia ZUS i przenoszenia odliczeń. Wynik nie jest deklaracją ani saldem konta.</Text></>:<Text style={{color:c.danger}}>{year!=="2026"?"Brak zweryfikowanych reguł dla tego roku.":!settings?"Najpierw skonfiguruj podatki.":"Sprawdź dane symulacji i ustawienia ZUS."}</Text>}
 </View>;
}

import {Text,View} from "react-native";
import type {annualEarnings} from "./annualEarnings";
import {freeColors as c} from "./freePalette";
import {formatMinorUnitsSummary as money} from "../utils/money";
type Row=ReturnType<typeof annualEarnings>["rows"][number];
const abs=(value:bigint)=>value<0n?-value:value;
export function annualChartScale(rows:readonly Row[]):bigint {
 return rows.reduce((max,row)=>{
  for(const value of [row.net,row.earnings?.remaining??null])if(value!==null&&abs(value)>max)max=abs(value);
  return max;
 },1n);
}
export function annualBarWidth(value:bigint,max:bigint):number {
 return Number(abs(value)*10000n/max)/100;
}
export function AnnualEarningsChart({rows}:{rows:readonly Row[]}){
 const max=annualChartScale(rows);
 const expenseMax=rows.reduce((m,row)=>{for(const v of [row.earnings?.costs,row.earnings?.totalTax])if(v!==undefined&&abs(v)>m)m=abs(v);return m;},1n);
 return <View style={{gap:10}}>
  <Text style={{color:c.text,fontWeight:"700"}}>Przychód i na rękę — porównanie miesięcy</Text>
  <Text style={{color:c.secondary}}>Niebieski: przychód netto · zielony: na rękę · czerwony: strata. Brak danych nie oznacza zera.</Text>
  {rows.map(row=><View key={row.month} style={{gap:3}}>
   <Text style={{color:c.text,fontWeight:"600"}}>{row.month}</Text>
   {([["Przychód",row.net],["Na rękę",row.earnings?.remaining??null]] as const).map(([label,value])=>
    <View key={label} accessible accessibilityLabel={label+": "+(value===null?"brak danych":money(value.toString(),"zł"))} style={{gap:2}}>
     <Text style={{color:c.secondary,fontSize:12}}>{label}: {value===null?"—":money(value.toString(),"zł")}</Text>
     {value!==null?<View style={{height:8,backgroundColor:c.border,borderRadius:4,overflow:"hidden"}}>
       <View style={{height:8,width:`${annualBarWidth(value,max)}%`,backgroundColor:value<0n?c.danger:label==="Przychód"?"#3478C8":"#16834B",borderRadius:4}}/>
     </View>:null}
    </View>)}
  </View>)}
  <Text style={{color:c.text,fontWeight:"700",fontSize:16,marginTop:12}}>Zakupy brutto i podatki</Text>
  <Text style={{color:c.secondary}}>Oddzielna skala · pełne wyliczenia miesięczne</Text>
  {rows.map(row=><View key={row.month} style={{gap:4}}>
    <Text style={{color:c.text,fontWeight:"600"}}>{row.month}</Text>
    {([["Zakupy brutto",row.earnings?.costs],["Podatki i składki",row.earnings?.totalTax]] as const).map(([label,value])=><View key={label} style={{gap:3}}><Text style={{color:c.secondary,fontSize:12}}>{label}: {value===undefined?"—":money(value.toString(),"zł")}</Text>{value!==undefined?<View style={{height:8,backgroundColor:c.surfaceMuted,borderRadius:4,overflow:"hidden"}}><View style={{height:8,width:`${annualBarWidth(value,expenseMax)}%`,backgroundColor:value<0n?c.danger:label==="Zakupy brutto"?c.secondary:c.warning,borderRadius:4}}/></View>:null}</View>)}
  </View>)}
 </View>;
}

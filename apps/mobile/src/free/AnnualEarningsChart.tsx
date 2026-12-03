import {useState} from "react";
import {Pressable,Text,View} from "react-native";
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
const metrics=["Przychód","Na rękę","Zakupy","Podatki"] as const;
type Metric=typeof metrics[number];
function amount(row:Row,metric:Metric):bigint|null {
 return metric==="Przychód"?row.net:metric==="Na rękę"?row.earnings?.remaining??null:metric==="Zakupy"?row.earnings?.costs??null:row.earnings?.totalTax??null;
}
export function AnnualEarningsChart({rows}:{rows:readonly Row[]}){
 const [metric,setMetric]=useState<Metric>("Na rękę");
 const [selected,setSelected]=useState<string|null>(null);
 const max=rows.reduce((m,r)=>{const v=amount(r,metric);return v!==null&&abs(v)>m?abs(v):m;},1n);
 const negative=rows.some(r=>(amount(r,metric)??0n)<0n);
 const current=rows.find(r=>r.month===selected)??[...rows].reverse().find(r=>amount(r,metric)!==null)??rows[0];
 const value=current?amount(current,metric):null;
 return <View style={{gap:12}}>
  <Text accessibilityRole="header" style={{color:c.text,fontWeight:"700",fontSize:18}}>Analiza roku</Text>
  <View style={{flexDirection:"row",flexWrap:"wrap",gap:6}}>
   {metrics.map(m=><Pressable key={m} accessibilityRole="button" accessibilityState={{selected:m===metric}} onPress={()=>setMetric(m)} style={{flexGrow:1,minHeight:48,justifyContent:"center",paddingHorizontal:10,borderRadius:12,backgroundColor:m===metric?c.accentSoft:c.surfaceMuted}}><Text style={{color:m===metric?c.accent:c.text,textAlign:"center",fontWeight:"600"}}>{m}</Text></Pressable>)}
  </View>
  <View style={{padding:12,borderRadius:12,backgroundColor:c.surfaceMuted,gap:4}}>
   <Text style={{color:c.secondary}}>{metric} · {current?.month??"—"}</Text>
   <Text style={{color:value!==null&&value<0n?c.danger:c.text,fontSize:24,fontWeight:"700"}}>{value===null?"Brak danych":money(value.toString(),"zł")}</Text>
  </View>
  <View style={{flexDirection:"row",gap:2}} accessibilityLabel="Miesiące analizy roku">
   {rows.map(row=>{const v=amount(row,metric);const h=v===null?0:annualBarWidth(v,max)*(negative?0.56:1.1);return <Pressable key={row.month} accessibilityRole="button" accessibilityState={{selected:row.month===current?.month}} accessibilityLabel={row.month+" "+metric+" "+(v===null?"brak danych":money(v.toString(),"zł"))} onPress={()=>setSelected(row.month)} style={{minWidth:0,flex:1,alignItems:"center",gap:5,paddingVertical:4,backgroundColor:row.month===current?.month?c.surfaceMuted:"transparent",borderRadius:6}}>
    <View style={{height:negative?57:112,width:"100%",justifyContent:"flex-end",alignItems:"center"}}>{v!==null&&v>=0n?<View style={{height:Math.max(2,h),width:"75%",borderRadius:3,backgroundColor:metric==="Na rękę"?c.success:c.accent}}/>:null}</View>
    <View style={{height:1,width:"100%",backgroundColor:c.border}}/>
    <View style={{height:negative?57:14,width:"100%",alignItems:"center"}}>{v!==null&&v<0n?<View style={{height:Math.max(2,h),width:"75%",borderRadius:3,backgroundColor:c.danger}}/>:v===null?<Text style={{color:c.secondary}}>–</Text>:null}</View>
    <Text style={{fontSize:10,color:c.secondary}}>{row.month.slice(-2)}</Text>
   </Pressable>})}
  </View>
  <Text style={{color:c.secondary,fontSize:12}}>Wybierz miesiąc, aby zobaczyć kwotę. Czerwony: wartość ujemna. Brak danych ≠ zero.</Text>
 </View>;
}

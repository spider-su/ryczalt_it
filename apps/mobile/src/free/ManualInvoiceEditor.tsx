import {manualCounterparties, searchManualCounterparties} from "./manualCounterparties";
import {useState} from "react";
import {Alert,Pressable,Text,TextInput,View} from "react-native";
import {freeColors as c} from "./freePalette";
import {formatMinorUnitsSummary as money,formatEditableMinorUnits} from "../utils/money";
import {fetchNbpRate} from "./nbpInvoiceFx";
import {monthEnd,parseManualAmount,manualAmounts,potentialDuplicate,validateManual,manualDirection,manualMarket,type ManualInvoice} from "./manualInvoices";
import {saveManualInvoice} from "./manualInvoiceStorage";
import type {KsefInvoice} from "./invoiceLedger";
export function ManualInvoiceEditor({nip,month,existing,ksef,manual,onSaved,onClose}:{nip:string;month:string;existing?:ManualInvoice;ksef:readonly KsefInvoice[];manual:readonly ManualInvoice[];onSaved:(rows:ManualInvoice[])=>void;onClose:()=>void}){
 const [direction,setDirection]=useState<"issued"|"received">(existing?manualDirection(existing):"issued"),[market,setMarket]=useState<"PL"|"EU">(existing?manualMarket(existing):"PL");
 const [supplier,setSupplier]=useState(existing?.supplier??""),[vatId,setVatId]=useState(existing?.vatId??""),[number,setNumber]=useState(existing?.number??""),[amount,setAmount]=useState(existing?formatEditableMinorUnits(existing.netMinor):"");
 const [partyPicker,setPartyPicker]=useState(false),[partySearch,setPartySearch]=useState(""),[creating,setCreating]=useState(false);
 const parties=searchManualCounterparties(manualCounterparties(ksef,manual),partySearch);
 const [currency,setCurrency]=useState<ManualInvoice["currency"]>(existing?.currency??"PLN"),[kind,setKind]=useState<ManualInvoice["kind"]>(existing?.kind??"service"),[rate,setRate]=useState<ManualInvoice["vatRate"]>(existing?.vatRate??23),[deduction,setDeduction]=useState<ManualInvoice["deduction"]>(existing?.deduction??100);
 const [date,setDate]=useState(existing?.taxDate??monthEnd(month)),[advanced,setAdvanced]=useState(existing?.kind==="goods"||existing?.rateSource==="manual"),[override,setOverride]=useState(existing?.rateSource==="manual"?(Number(existing.rateScaled)/10000).toFixed(4):""),[overrideDate,setOverrideDate]=useState(existing?.rateSource==="manual"?existing.rateDate:""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[preview,setPreview]=useState<ManualInvoice|null>(null);
 const field=(label:string,value:string,set:(v:string)=>void,decimal=false)=><View style={{gap:4}}><Text style={{color:c.secondary}}>{label}</Text><TextInput accessibilityLabel={label} keyboardType={decimal?"decimal-pad":"default"} editable={!busy} value={value} onChangeText={v=>{set(v);setPreview(null);}} style={{borderWidth:1,borderColor:c.border,borderRadius:12,padding:12,color:c.text,backgroundColor:c.surface}}/></View>;
 const choices=<T extends string|number>(values:readonly T[],value:T,set:(v:T)=>void)=><View style={{flexDirection:"row",flexWrap:"wrap",gap:6}}>{values.map(v=><Pressable key={v} disabled={busy} accessibilityRole="button" accessibilityState={{selected:v===value}} onPress={()=>{set(v);setPreview(null);}} style={{padding:10,minHeight:48,justifyContent:"center",flexGrow:1,borderRadius:10,backgroundColor:v===value?c.accentSoft:c.surfaceMuted}}><Text style={{color:v===value?c.accent:c.text,fontWeight:"600",textAlign:"center"}}>{v==="issued"?"Sprzedaż":v==="received"?"Zakup":v==="service"?"Import usług UE":v==="goods"?"WNT":v==="PL"?"Polska":v==="EU"?"UE":v}</Text></Pressable>)}</View>;
 async function prepare(){
 setBusy(true);setError("");try{
 if(!supplier.trim()||!vatId.trim()||!number.trim())throw Error("Uzupełnij dane kontrahenta i numer faktury");
 if(direction==="received"&&kind==="goods"&&!advanced)throw Error("Potwierdź dokładną datę podatkową WNT");
 const netMinor=parseManualAmount(amount);
 const custom=currency!=="PLN"&&override.trim()!=="";
 if(custom&&!/^\d+(?:[,.]\d{1,4})?$/.test(override.trim()))throw Error("Nieprawidłowy kurs");
 const fx=custom?{rateScaled:Math.round(Number(override.replace(",","."))*10000).toString(),effectiveDate:overrideDate}:currency==="PLN"?{rateScaled:"10000",effectiveDate:date}:existing&&existing.rateSource!=="manual"&&existing.currency===currency&&existing.taxDate===date?{rateScaled:existing.rateScaled,effectiveDate:existing.rateDate}:await fetchNbpRate(currency,date);
 const row=validateManual({source:"manual",id:existing?.id??"manual-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2),month,direction,market:direction==="received"?"EU":market,supplier:supplier.trim(),vatId:vatId.trim(),number:number.trim(),kind:direction==="issued"?"service":kind,currency,netMinor,taxDate:date,rateScaled:fx.rateScaled,rateDate:fx.effectiveDate,rateSource:currency==="PLN"?"PLN":custom?"manual":"NBP",vatRate:direction==="issued"&&market==="EU"?0:rate,deduction:direction==="issued"?0:deduction});
 if(potentialDuplicate(row,ksef))throw Error("Możliwy duplikat faktury KSeF — sprawdź dokument");
 setPreview(row);
 }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 async function persist(row:ManualInvoice,remove=false){setBusy(true);setError("");try{onSaved(await saveManualInvoice(nip,row,remove));onClose();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
 const button=(label:string,action:()=>void)=><Pressable accessibilityRole="button" disabled={busy} onPress={action} style={{padding:14,backgroundColor:c.accentSoft,borderRadius:12}}><Text style={{color:c.accent,fontWeight:"700",textAlign:"center"}}>{label}</Text></Pressable>;
 return <View style={{gap:12,padding:12,backgroundColor:c.surface,borderRadius:16}}>
 {button("‹ Wróć do faktur",onClose)}
 <Text accessibilityRole="header" style={{fontWeight:"700",fontSize:18,color:c.text}}>Faktura spoza KSeF · {month.slice(5)}/{month.slice(0,4)}</Text>
 {choices(["issued","received"] as const,direction,v=>{setDirection(v);setMarket(v==="issued"?"PL":"EU");setCurrency(v==="issued"?"PLN":"EUR");setKind("service");setRate(23);})}
 {direction==="issued"?choices(["PL","EU"] as const,market,v=>{setMarket(v);setCurrency(v==="PL"?"PLN":"EUR");}):null}
 <Text style={{color:c.secondary}}>{direction==="issued"?"Klient":"Dostawca"}</Text>
 {supplier&&vatId&&!creating?<View style={{padding:12,borderRadius:12,backgroundColor:c.surfaceMuted,gap:4}}><Text style={{color:c.text,fontWeight:"700"}}>{supplier}</Text><Text style={{color:c.secondary}}>{vatId}</Text>{button("Edytuj dane kontrahenta",()=>{setCreating(true);setPreview(null);})}</View>:null}
 {button(partyPicker?"Zamknij listę":"Wybierz kontrahenta",()=>{setPartyPicker(v=>!v);setPartySearch("");})}
 {partyPicker?<View style={{gap:6}}>
 {field("Szukaj po nazwie lub NIP",partySearch,setPartySearch)}
 {parties.slice(0,20).map(p=><Pressable key={p.vatId} accessibilityRole="button" disabled={busy} onPress={()=>{setSupplier(p.name);setVatId(p.vatId);setCreating(false);setPartyPicker(false);setPreview(null);}} style={{padding:12,borderRadius:10,backgroundColor:c.surfaceMuted}}><Text style={{color:c.text,fontWeight:"600"}}>{p.name}</Text><Text style={{color:c.secondary}}>{p.vatId}</Text></Pressable>)}
 {parties.length===0?<Text style={{color:c.secondary}}>Brak kontrahentów.</Text>:null}
 {parties.length>20?<Text style={{color:c.secondary}}>Zawęź wyszukiwanie.</Text>:null}
 </View>:null}
 {button("+ Nowy kontrahent",()=>{setSupplier("");setVatId("");setCreating(true);setPartyPicker(false);setPreview(null);})}
 {creating?<>{field("Nazwa kontrahenta",supplier,setSupplier)}{field("VAT UE / NIP",vatId,setVatId)}<Text style={{color:c.secondary}}>Kontrahent będzie dostępny przy następnej fakturze po zapisaniu dokumentu.</Text></>:null}
 {field("Numer faktury",number,setNumber)}
 {direction==="received"?choices(["service","goods"] as const,kind,v=>{setKind(v);if(v==="goods")setAdvanced(true);}):null}
 <View style={{gap:6}}>{field("Kwota netto",amount,setAmount,true)}{choices(["PLN","EUR","USD"] as const,currency,setCurrency)}</View>
 {direction==="issued"&&market==="EU"?<Text>Usługi B2B UE · odwrotne obciążenie (NP, bez polskiego VAT). Potwierdź miejsce świadczenia i status VAT kontrahenta.</Text>:<><Text style={{color:c.secondary}}>Polska stawka VAT (%)</Text>{choices([23,8,5,0] as const,rate,setRate)}</>}
 {direction==="received"?<><Text style={{color:c.secondary}}>Odliczenie VAT (%)</Text>{choices([100,50,0] as const,deduction,setDeduction)}</>:null}
 {button("Opcje zaawansowane · data podatkowa",()=>setAdvanced(v=>!v))}
 {advanced&&currency!=="PLN"?<>{field("Kurs własny (opcjonalnie)",override,setOverride,true)}{override.trim()?field("Data kursu (RRRR-MM-DD)",overrideDate,setOverrideDate):null}</>:null}
 {advanced||kind==="goods"?field("Data obowiązku podatkowego (RRRR-MM-DD)",date,setDate):<Text>Usługa miesięczna: {date} · kurs NBP z poprzedniego dnia roboczego.</Text>}
 <Text style={{color:c.secondary}}>{direction==="issued"?"Potwierdź okres sprzedaży, właściwą stawkę VAT i prawo do wystawienia faktury poza KSeF. Sprzedaż UE dotyczy usług B2B.":"Potwierdź import usług lub WNT oraz właściwy okres i stawkę VAT. Kwota netto bez zagranicznego VAT."}</Text>
 {preview?<View style={{gap:6}}><Text>Kurs {preview.rateSource==="manual"?"własny":"NBP"}: {Number(preview.rateScaled)/10000} · {preview.rateDate}</Text><Text>Netto PLN: {money(manualAmounts(preview).net.toString(),"zł")}</Text><Text>VAT należny: {money(manualAmounts(preview).output.toString(),"zł")}</Text>{manualDirection(preview)==="received"?<Text>VAT do odliczenia: {money(manualAmounts(preview).input.toString(),"zł")}</Text>:<Text>Brutto PLN: {money((manualAmounts(preview).net+manualAmounts(preview).output).toString(),"zł")}</Text>}{button("Potwierdź i zapisz",()=>void persist(preview))}</View>:button(busy?"Pobieranie kursu…":"Przelicz i sprawdź",()=>void prepare())}
 {existing?button("Usuń fakturę",()=>Alert.alert("Usunąć fakturę?","",[{text:"Anuluj"},{text:"Usuń",style:"destructive",onPress:()=>void persist(existing,true)}])):null}
 {button("Anuluj",onClose)}{error?<Text accessibilityRole="alert" style={{color:c.danger}}>{error}</Text>:null}</View>;
}

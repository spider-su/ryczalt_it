import {useState} from "react";
import {Alert,Pressable,Text,View} from "react-native";
import * as FS from "expo-file-system/legacy";
import * as DocumentPicker from "expo-document-picker";
import {freeColors as c} from "./freePalette";
import {exportBackup,restoreBackup} from "./portableBackup";
export function PortableBackupPanel({nip,onRestored}:{nip:string;onRestored:()=>void}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const run=async(action:()=>Promise<void>)=>{setBusy(true);setMessage("");try{await action();}catch(e){setMessage(e instanceof Error?e.message:String(e));}finally{setBusy(false);}};
 async function save(){
  const raw=await exportBackup(nip);
  const folder=await FS.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if(!folder.granted)return;
  const uri=await FS.StorageAccessFramework.createFileAsync(folder.directoryUri,"RyczaltIT-"+new Date().toISOString().slice(0,10)+".json","application/json");
  await FS.writeAsStringAsync(uri,raw);
  setMessage("Kopia zapisana w wybranym folderze.");
 }
 async function restore(){
  const result=await DocumentPicker.getDocumentAsync({type:"application/json",copyToCacheDirectory:true});
  if(result.canceled)return;
  const asset=result.assets[0];if(!asset)return;
  try {
   const size = asset.size ?? await FS.getInfoAsync(asset.uri).then(info => info.exists ? info.size : undefined);
   if(size!==undefined&&size>50_000_000)throw Error("Kopia jest zbyt duża");
   const count=await restoreBackup(nip,await FS.readAsStringAsync(asset.uri));
   setMessage("Odtworzono pliki: "+count+". Odśwież KSeF.");
   onRestored();
  } finally {
   // The picker copies plaintext into app cache. Never delete the user's original.
   if(FS.cacheDirectory && asset.uri.startsWith(FS.cacheDirectory))
    await FS.deleteAsync(asset.uri,{idempotent:true});
  }
 }
 const button=(label:string,onPress:()=>void)=><Pressable accessibilityRole="button" disabled={busy} onPress={onPress} style={{padding:14,backgroundColor:c.accentSoft,borderRadius:12}}><Text style={{color:c.accent,fontWeight:"700"}}>{label}</Text></Pressable>;
 return <View style={{gap:10}}>
 <Text style={{color:c.text,fontWeight:"700"}}>Kopia danych</Text>
 <Text style={{color:c.secondary}}>Kopia JSON zawiera poufne dane finansowe i nie jest szyfrowana. Przechowuj ją bezpiecznie. Nie zawiera tokenu KSeF. Odtwarzanie wymaga tego samego NIP i nie nadpisuje istniejących danych.</Text>
 {button("Eksportuj kopię JSON",()=>Alert.alert("Eksport danych","Plik zawiera dane finansowe w postaci jawnej.",[{text:"Anuluj",style:"cancel"},{text:"Eksportuj",onPress:()=>void run(save)}]))}
 {button("Odtwórz kopię JSON",()=>void run(restore))}
 {busy?<Text style={{color:c.secondary}}>Przetwarzanie…</Text>:null}
 {message?<Text accessibilityLiveRegion="polite" style={{color:c.text}}>{message}</Text>:null}
 </View>;
}

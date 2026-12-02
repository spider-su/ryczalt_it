import * as FS from "expo-file-system/legacy";
import { KSEF_REQUEST_INTERVAL_MS, type KsefRequestKind } from "./ksefRequestPacer";
type Deadlines=Partial<Record<KsefRequestKind,number>>;
const pending=new Map<string,Promise<void>>();
function path(nip:string):string {
 if(!/^\d{10}$/.test(nip)||!FS.documentDirectory)throw Error("Invalid KSeF context");
 return FS.documentDirectory+"RyczaltIT/"+nip+"/ksef-pacing.json";
}
export async function paceDurableKsef(nip:string,kind:KsefRequestKind,now=Date.now,sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))):Promise<void>{
 const previous=pending.get(nip)??Promise.resolve();
 const task=previous.then(async()=>{
  const file=path(nip);
  const state:Deadlines=(await FS.getInfoAsync(file)).exists?JSON.parse(await FS.readAsStringAsync(file)): {};
  const raw=state[kind];
  const next=typeof raw==="number"&&Number.isFinite(raw)?raw:0;
  if(next>now())await sleep(next-now());
  state[kind]=now()+KSEF_REQUEST_INTERVAL_MS[kind];
  await FS.makeDirectoryAsync(file.slice(0,file.lastIndexOf("/")+1),{intermediates:true});
  await FS.writeAsStringAsync(file+".tmp",JSON.stringify(state));
  await FS.moveAsync({from:file+".tmp",to:file});
 });
 const settled=task.catch(()=>undefined);pending.set(nip,settled);
 try{await task;}finally{if(pending.get(nip)===settled)pending.delete(nip);}
}

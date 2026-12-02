import {describe,it,expect,vi} from "vitest";
const files=vi.hoisted(()=>new Map<string,string>());
vi.mock("expo-file-system/legacy",()=>({documentDirectory:"file:///test/",getInfoAsync:async(p:string)=>({exists:files.has(p)}),readAsStringAsync:async(p:string)=>files.get(p),makeDirectoryAsync:async()=>{},writeAsStringAsync:async(p:string,s:string)=>{files.set(p,s);},moveAsync:async({from,to}:{from:string;to:string})=>{files.set(to,files.get(from)!);files.delete(from);}}));
import {paceDurableKsef} from "./durableKsefPacing";
describe("durable KSeF pacing",()=>{it("respects persisted deadlines across calls and isolates taxpayer contexts",async()=>{
 let time=1000000;const now=()=>time;const sleep=vi.fn(async(ms:number)=>{time+=ms;});
 await paceDurableKsef("1111111111","xml",now,sleep);
 await paceDurableKsef("2222222222","xml",now,sleep);
 expect(sleep).not.toHaveBeenCalled();
 await paceDurableKsef("1111111111","xml",now,sleep);
 expect(sleep).toHaveBeenCalledWith(60000);
});});

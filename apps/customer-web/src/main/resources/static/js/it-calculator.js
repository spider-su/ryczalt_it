(function(root){
"use strict";
const DEFAULT={v:1,rate:"25000",unit:"month",salary:"25000",cost:"150",days:252,leave:20,hours:8,insurance:"standard",sickness:false,prior:"",commute:false,equal:false};
const round=(n,d=10000n)=>(n+d/2n)/d;
const max=(a,b)=>a>b?a:b;
const money=s=>typeof s==="string"&&/^\d{1,8}(?:[.,]\d{1,2})?$/.test(s)?BigInt(s.split(/[.,]/)[0])*100n+BigInt((s.split(/[.,]/)[1]||"").padEnd(2,"0")):null;
function validate(s){
 if(!s||s.v!==1||!["month","day","hour"].includes(s.unit)||!["standard","employment"].includes(s.insurance))return null;
 for(const k of ["rate","salary","cost"])if(money(s[k])===null)return null;
 if(s.prior!==""&&money(s.prior)===null)return null;
 for(const [k,min,limit] of [["days",1,366],["leave",0,366],["hours",1,24]])if(!Number.isInteger(s[k])||s[k]<min||s[k]>limit)return null;
 if(s.leave>s.days||["sickness","commute","equal"].some(k=>typeof s[k]!=="boolean"))return null;
 return Object.fromEntries(Object.keys(DEFAULT).map(k=>[k,s[k]]));
}
function uop(gross,commute){
 let social=0n,health=0n,employer=0n,cap=28260000n;
 for(let i=0;i<12;i++){
  const capped=gross<cap?gross:cap;cap-=capped;
  const employee=round(capped*976n)+round(capped*150n)+round(gross*245n);
  social+=employee;health+=round((gross-employee)*900n);
  employer+=gross+round(capped*976n)+round(capped*650n)+round(gross*167n)+round(gross*245n)+round(gross*10n);
 }
 const annual=gross*12n,base=round(max(0n,annual-social-(commute?360000n:300000n)),100n);
 const tax=max(0n,base<=120000n?round(base*12n,100n)-3600n:10800n+round((base-120000n)*32n,100n))*100n;
 return {annual,social,health,tax,employer,net:annual-social-health-tax};
}
function calculate(raw){
 const s=validate(raw);if(!s)return null;
 const employment=uop(money(s.salary),s.commute);
 const rate=money(s.rate),billable=BigInt(s.days-s.leave);
 const revenue=s.equal?employment.employer: s.unit==="month"?round(rate*12n*billable,BigInt(s.days)):rate*billable*BigInt(s.unit==="hour"?s.hours:1);
 const cost=money(s.cost)*12n;
 const social=s.insurance==="employment"?0n:(164982n+(s.sickness?13847n:0n))*12n;
 const fund=s.insurance==="employment"?0n:13847n*12n;
 const threshold=max(0n,revenue-social);
 const monthlyHealth=threshold<=6000000n?49835n:threshold<=30000000n?83058n:149504n;
 const prior=s.prior===""?threshold:money(s.prior);
 const advance=prior<=6000000n?49835n:prior<=30000000n?83058n:149504n;
 const health=monthlyHealth*12n;
 // Annual economic estimate assumes final health liability is deductible in this year.
 const base=round(max(0n,revenue-social-round(health,2n)),100n);
 const tax=round(base*12n,100n)*100n;
 return {employment,b2b:{revenue,cost,social,fund,health,tax,advanceHealth:advance,healthAdjustment:health-advance*12n,net:revenue-cost-social-fund-health-tax},difference:revenue-cost-social-fund-health-tax-employment.net};
}
function encode(s){const valid=validate(s);if(!valid)throw Error("Invalid scenario");return "#it-v1="+encodeURIComponent(JSON.stringify(valid));}
function decode(hash){try{if(!hash.startsWith("#it-v1=")||hash.length>4096)return null;return validate(JSON.parse(decodeURIComponent(hash.slice(7))));}catch{return null;}}
root.ITCalculator={DEFAULT,calculate,validate,encode,decode,money};
})(globalThis);

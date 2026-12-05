(function(root){
"use strict";
const DEFAULT={v:1,rate:"25000",unit:"month",salary:"25000",cost:"150",calendar:"holidays",days:253,leave:20,leaveAllocation:"proportional",leaveByMonth:null,hours:8,insurance:"standard",sickness:false,prior:"",commute:false,equal:false};
const round=(n,d=10000n)=>(n+d/2n)/d;
const max=(a,b)=>a>b?a:b;
const money=s=>typeof s==="string"&&/^\d{1,8}(?:[.,]\d{1,2})?$/.test(s)?BigInt(s.split(/[.,]/)[0])*100n+BigInt((s.split(/[.,]/)[1]||"").padEnd(2,"0")):null;
function calendarDays(mode,custom){
 const holidays=new Set(["1-1","1-6","4-5","4-6","5-1","5-3","5-24","6-4","8-15","11-1","11-11","12-24","12-25","12-26"]);
 const days=Array.from({length:12},(_,m)=>{let count=0;for(let d=1;d<=new Date(Date.UTC(2026,m+1,0)).getUTCDate();d++){const w=new Date(Date.UTC(2026,m,d)).getUTCDay();if(w>0&&w<6&&(mode==="weekdays"||!holidays.has(`${m+1}-${d}`)))count++;}return count;});
 if(mode==="custom"){const total=days.reduce((a,b)=>a+b,0);let sum=0,prev=0;return days.map(d=>{sum+=d;const next=Math.round(sum*custom/total),n=next-prev;prev=next;return n;});}return days;
}
function validate(s){
 if(!s||typeof s!=="object")return null;
 const legacyCalendar=s.calendar===undefined;
 s={...DEFAULT,...s};
 if(legacyCalendar)s.calendar="custom";
 if(s&&!["holidays","weekdays","custom"].includes(s.calendar))return null;
 if(s&&s.calendar!=="custom")s={...s,days:calendarDays(s.calendar).reduce((a,b)=>a+b,0)};
 if(!s||s.v!==1||!["month","day","hour"].includes(s.unit)||!["standard","employment"].includes(s.insurance))return null;
 for(const k of ["rate","salary","cost"])if(money(s[k])===null)return null;
 if(s.prior!==""&&money(s.prior)===null)return null;
 for(const [k,min,limit] of [["days",1,366],["leave",0,366],["hours",1,24]])if(!Number.isInteger(s[k])||s[k]<min||s[k]>limit)return null;
 if(!["proportional","monthly"].includes(s.leaveAllocation))return null;
 if(s.leaveAllocation==="monthly"&&(!Array.isArray(s.leaveByMonth)||s.leaveByMonth.length!==12||s.leaveByMonth.some((n,i)=>!Number.isInteger(n)||n<0||n>calendarDays(s.calendar,s.days)[i])||s.leaveByMonth.reduce((a,b)=>a+b,0)!==s.leave))return null;
 if(s.leaveAllocation==="proportional")s.leaveByMonth=null;
 if(s.leave>s.days||["sickness","commute","equal"].some(k=>typeof s[k]!=="boolean"))return null;
 return Object.fromEntries(Object.keys(DEFAULT).map(k=>[k,s[k]]));
}
function uop(gross,commute){
 let social=0n,health=0n,employer=0n,cap=28260000n;const months=[];
 for(let i=0;i<12;i++){
  const capped=gross<cap?gross:cap;cap-=capped;
  const employee=round(capped*976n)+round(capped*150n)+round(gross*245n);
  const h=round((gross-employee)*900n);social+=employee;health+=h;months.push({gross,social:employee,health:h});
  employer+=gross+round(capped*976n)+round(capped*650n)+round(gross*167n)+round(gross*245n)+round(gross*10n);
 }
 const annual=gross*12n,base=round(max(0n,annual-social-(commute?360000n:300000n)),100n);
 const tax=max(0n,base<=120000n?round(base*12n,100n)-3600n:10800n+round((base-120000n)*32n,100n))*100n;
 let cumulative=0n,previous=0n;for(const [i,m] of months.entries()){cumulative+=m.gross-m.social;const base=round(max(0n,cumulative-BigInt(i+1)*(commute?30000n:25000n)),100n);const due=max(0n,base<=120000n?round(base*12n,100n)-3600n:10800n+round((base-120000n)*32n,100n))*100n;m.tax=due-previous;previous=due;m.net=m.gross-m.social-m.health-m.tax;}
 return {annual,social,health,tax,employer,net:annual-social-health-tax,months};
}
function calculate(raw){
 const s=validate(raw);if(!s)return null;
 const employment=uop(money(s.salary),s.commute);
 const rate=money(s.rate),billable=BigInt(s.days-s.leave);
 const days=calendarDays(s.calendar,s.days);let elapsed=0,previousLeave=0,previousRevenue=0n,worked=0n;
 const months=days.map((day,i)=>{elapsed+=day;const cumulativeLeave=Math.round(elapsed*s.leave/s.days),leave=s.leaveAllocation==="monthly"?s.leaveByMonth[i]:cumulativeLeave-previousLeave;previousLeave=cumulativeLeave;const work=day-leave;worked+=BigInt(work);let revenue;if(s.equal||s.calendar==="custom"&&s.unit==="month"){const total=s.equal?employment.employer:round(rate*12n*billable,BigInt(s.days));const next=billable===0n?round(total*BigInt(i+1),12n):round(total*worked,billable);revenue=next-previousRevenue;previousRevenue=next;}else revenue=s.unit==="month"?(day?round(rate*BigInt(work),BigInt(day)):0n):rate*BigInt(work)*BigInt(s.unit==="hour"?s.hours:1);return {days:day,leave,work,revenue};});
 const revenue=months.reduce((a,m)=>a+m.revenue,0n);
 const cost=money(s.cost)*12n;
 const social=s.insurance==="employment"?0n:(164982n+(s.sickness?13847n:0n))*12n;
 const fund=s.insurance==="employment"?0n:13847n*12n;
 const threshold=max(0n,revenue-social);
 const monthlyHealth=threshold<=6000000n?49835n:threshold<=30000000n?83058n:149504n;
 const prior=s.prior===""?threshold:money(s.prior);
 const advance=prior<=6000000n?49835n:prior<=30000000n?83058n:149504n;
 const health=monthlyHealth*12n;
 // Annual economic estimate assumes final health liability is deductible in this year.
 const deductibleHealth=round(health,2n);
 const base=round(max(0n,revenue-social-deductibleHealth),100n);
 const tax=round(base*12n,100n)*100n;
 let cumulativeRevenue=0n,previousTax=0n;for(const [i,m] of months.entries()){m.cost=cost/12n;m.social=social/12n;m.fund=fund/12n;m.health=monthlyHealth;cumulativeRevenue+=m.revenue;const deductibleMonthlyHealth=round(m.health,2n);const due=round(round(max(0n,cumulativeRevenue-BigInt(i+1)*(m.social+deductibleMonthlyHealth)),100n)*12n,100n)*100n; m.tax=i===11?tax-previousTax:max(0n,due-previousTax);previousTax+=m.tax;m.net=m.revenue-m.cost-m.social-m.fund-m.health-m.tax;}
 return {employment,b2b:{months,revenue,cost,social,fund,health,tax,advanceHealth:advance,healthAdjustment:health-advance*12n,net:revenue-cost-social-fund-health-tax},difference:revenue-cost-social-fund-health-tax-employment.net};
}
function equivalentRates(raw){
 const s=validate(raw);if(!s)return null;
 const rate=money(s.rate),days=BigInt(s.days),hours=BigInt(s.hours);
 if(s.unit==="month")return {month:rate,day:round(rate*12n,days),hour:round(rate*12n,days*hours)};
 if(s.unit==="day")return {month:round(rate*days,12n),day:rate,hour:round(rate,hours)};
 return {month:round(rate*hours*days,12n),day:rate*hours,hour:rate};
}
function encode(s){const valid=validate(s);if(!valid)throw Error("Invalid scenario");return "#it-v1="+encodeURIComponent(JSON.stringify(valid));}
function decode(hash){try{if(!hash.startsWith("#it-v1=")||hash.length>4096)return null;return validate(JSON.parse(decodeURIComponent(hash.slice(7))));}catch{return null;}}
root.ITCalculator={DEFAULT,calculate,equivalentRates,validate,encode,decode,money,calendarDays};
})(globalThis);

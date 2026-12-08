(function(root){
"use strict";
const DEFAULT={v:1,year:2026,monthlyModel:"fixed",taxRate:"12",pit2:true,vatRate:"23",costVat:"23",vatDeduction:"100",currency:"PLN",fx:"1",raise:"0",openingSocial:"0",openingHealth:"0",openingFund:"0",openingPit:"0",priorSettlement:"0",rate:"25000",unit:"month",salary:"25000",cost:"150",calendar:"holidays",days:253,leave:20,leaveAllocation:"proportional",leaveByMonth:null,hours:8,insurance:"standard",sickness:false,prior:"",commute:false,equal:false};
const round=(n,d=10000n)=>(n+d/2n)/d;
const max=(a,b)=>a>b?a:b;
const money=s=>typeof s==="string"&&/^\d{1,8}(?:[.,]\d{1,2})?$/.test(s)?BigInt(s.split(/[.,]/)[0])*100n+BigInt((s.split(/[.,]/)[1]||"").padEnd(2,"0")):null;
const RULES={2026:{cap:28260000n,minimum:480600n,base:565200n,health:[49835n,83058n,149504n],estimated:false},2027:{cap:28260000n,minimum:495000n,base:565200n,health:[49835n,83058n,149504n],estimated:true}};
function calendarDays(mode,custom,year=2026){
 const holidays=new Set(["1-1","1-6","5-1","5-3","8-15","11-1","11-11","12-24","12-25","12-26",...(year===2027?["3-28","3-29","5-16","5-27"]:["4-5","4-6","5-24","6-4"])]);
 const days=Array.from({length:12},(_,m)=>{let count=0;for(let d=1;d<=new Date(Date.UTC(year,m+1,0)).getUTCDate();d++){const w=new Date(Date.UTC(year,m,d)).getUTCDay();if(w>0&&w<6&&(mode==="weekdays"||!holidays.has(`${m+1}-${d}`)))count++;}return count;});
 if(mode==="employment"){for(let m=0;m<12;m++)for(let d=1;d<=new Date(Date.UTC(year,m+1,0)).getUTCDate();d++)if(new Date(Date.UTC(year,m,d)).getUTCDay()===6&&holidays.has(`${m+1}-${d}`))days[m]--; }
 if(mode==="custom"){const total=days.reduce((a,b)=>a+b,0);let sum=0,prev=0;return days.map(d=>{sum+=d;const next=Math.round(sum*custom/total),n=next-prev;prev=next;return n;});}return days;
}
function validate(s){
 if(!s||typeof s!=="object")return null;
 const legacyCalendar=s.calendar===undefined;
 s={...DEFAULT,...s};
 if(legacyCalendar)s.calendar="custom";
 if(s&&!["holidays","weekdays","custom","employment"].includes(s.calendar))return null;
 if(![2026,2027].includes(s.year))return null;
 if(s&&s.calendar!=="custom")s={...s,days:calendarDays(s.calendar,undefined,s.year).reduce((a,b)=>a+b,0)};
 if(!s||s.v!==1||!["month","day","hour"].includes(s.unit)||!["standard","employment","preferential","start"].includes(s.insurance))return null;
 if(!["fixed","daily"].includes(s.monthlyModel))return null;
 if(!["8.5","12","15","17"].includes(s.taxRate)||!["0","5","8","23"].includes(s.vatRate)||!["0","5","8","23"].includes(s.costVat)||!["0","50","100"].includes(s.vatDeduction)||!["PLN","EUR","USD"].includes(s.currency)||typeof s.pit2!=="boolean")return null;
 for(const k of ["rate","salary","cost","fx","raise","openingSocial","openingHealth","openingFund","openingPit","priorSettlement"])if(money(s[k])===null)return null;
 if(money(s.fx)===0n||money(s.raise)>10000n)return null;
 if(s.prior!==""&&money(s.prior)===null)return null;
 for(const [k,min,limit] of [["days",1,366],["leave",0,366],["hours",1,24]])if(!Number.isInteger(s[k])||s[k]<min||s[k]>limit)return null;
 if(!["proportional","monthly"].includes(s.leaveAllocation))return null;
 if(s.leaveAllocation==="monthly"&&(!Array.isArray(s.leaveByMonth)||s.leaveByMonth.length!==12||s.leaveByMonth.some((n,i)=>!Number.isInteger(n)||n<0||n>calendarDays(s.calendar,s.days,s.year)[i])||s.leaveByMonth.reduce((a,b)=>a+b,0)!==s.leave))return null;
 if(s.leaveAllocation==="proportional")s.leaveByMonth=null;
 if(s.leave>s.days||["sickness","commute","equal"].some(k=>typeof s[k]!=="boolean"))return null;
 return Object.fromEntries(Object.keys(DEFAULT).map(k=>[k,s[k]]));
}
function uop(gross,commute,pit2,rules){
 let social=0n,health=0n,employer=0n,cap=rules.cap;const months=[];
 for(let i=0;i<12;i++){
  const capped=gross<cap?gross:cap;cap-=capped;
  const employee=round(capped*976n)+round(capped*150n)+round(gross*245n);
  const h=round((gross-employee)*900n);social+=employee;health+=h;months.push({gross,social:employee,health:h});
  employer+=gross+round(capped*976n)+round(capped*650n)+round(gross*167n)+round(gross*245n)+round(gross*10n);
 }
 const annual=gross*12n,base=round(max(0n,annual-social-(commute?360000n:300000n)),100n);
 const tax=max(0n,base<=120000n?round(base*12n,100n)-3600n:10800n+round((base-120000n)*32n,100n))*100n;
 let cumulative=0n,withheld=0n;for(const m of months){const taxable=round(max(0n,m.gross-m.social-(commute?30000n:25000n)),100n);const lower=max(0n,120000n-cumulative);const low=taxable<lower?taxable:lower;const high=taxable-low; m.tax=max(0n,round(low*12n+high*32n,100n)-(pit2?300n:0n))*100n;cumulative+=taxable;withheld+=m.tax;m.net=m.gross-m.social-m.health-m.tax;}
 const settlement=tax-withheld;
 return {annual,social,health,tax,employer,net:annual-social-health-tax,months,withheld,settlement};
}
function calculate(raw){
 const s=validate(raw);if(!s)return null;
 const rules=RULES[s.year],employment=uop(money(s.salary),s.commute,s.pit2,rules);
 const rate=round(money(s.rate)*(s.currency==="PLN"?100n:money(s.fx)),100n),billable=BigInt(s.days-s.leave);
 const days=calendarDays(s.calendar,s.days,s.year);let elapsed=0,previousLeave=0,previousRevenue=0n,worked=0n;
 const months=days.map((day,i)=>{elapsed+=day;const cumulativeLeave=Math.round(elapsed*s.leave/s.days),leave=s.leaveAllocation==="monthly"?s.leaveByMonth[i]:cumulativeLeave-previousLeave;previousLeave=cumulativeLeave;const work=day-leave;worked+=BigInt(work);let revenue;if(s.equal||(s.calendar==="custom"||s.monthlyModel==="daily")&&s.unit==="month"){const total=s.equal?(billable===0n?0n:employment.employer):round(rate*12n*billable,BigInt(s.days));const next=billable===0n?round(total*BigInt(i+1),12n):round(total*worked,billable);revenue=next-previousRevenue;previousRevenue=next;}else revenue=s.unit==="month"?(day?round(rate*BigInt(work),BigInt(day)):0n):rate*BigInt(work)*BigInt(s.unit==="hour"?s.hours:1);return {days:day,leave,work,revenue};});
 const revenue=months.reduce((a,m)=>a+m.revenue,0n);
 const taxRate=BigInt(Math.round(Number(s.taxRate)*100));
 const taxFor=(revenue,social,health)=>round(round(max(0n,revenue-social-round(health,2n)),100n)*taxRate,10000n)*100n;
 const tier=amount=>rules.health[amount<=6000000n?0:amount<=30000000n?1:2];
 const costNet=money(s.cost),inputVat=round(costNet*BigInt(s.costVat),100n),deductedVat=round(inputVat*BigInt(s.vatDeduction),100n);
 const monthlyCost=costNet+inputVat-deductedVat;
 let social=0n,fund=0n,cumulativeRevenue=0n,advanceTotal=0n,vat=0n;
 for(const [i,m] of months.entries()){
  const mode=s.insurance==="start"?(i<6?"employment":"preferential"):s.insurance;
  const base=mode==="standard"?rules.base:mode==="preferential"?round(rules.minimum*30n,100n):0n;
  m.social=round(base*1952n)+round(base*800n)+round(base*167n)+(s.sickness?round(base*245n):0n);
  m.fund=mode==="standard"?round(base*245n):0n;
  social+=m.social;fund+=m.fund;cumulativeRevenue+=m.revenue;
  m.advanceHealth=tier(s.prior===""?max(0n,cumulativeRevenue-social):money(s.prior));advanceTotal+=m.advanceHealth;
  m.cost=monthlyCost;m.vat=round(m.revenue*BigInt(s.vatRate),100n)-deductedVat;vat+=m.vat;
 }
 const cost=monthlyCost*12n,monthlyHealth=tier(max(0n,revenue-social)),health=monthlyHealth*12n;
 const tax=taxFor(revenue,social,health);
 let previousTax=0n,paidSocial=0n,paidHealth=0n,paidFund=0n,paidPit=0n,actualTax=0n,actualRevenue=0n,economicSocial=0n;
 for(const [i,m] of months.entries()){
  actualRevenue+=m.revenue;economicSocial+=m.social;m.health=monthlyHealth;
  const due=taxFor(actualRevenue,economicSocial,monthlyHealth*BigInt(i+1));
  m.tax=due-previousTax;previousTax=due;m.net=m.revenue-m.cost-m.social-m.fund-m.health-m.tax;
  m.paidSocial=i?months[i-1].social:money(s.openingSocial);
  m.paidFund=i?months[i-1].fund:money(s.openingFund);
  m.paidHealth=(i?months[i-1].advanceHealth:money(s.openingHealth))+(i===4?money(s.priorSettlement):0n);
  m.paidPit=i?months[i-1].actualTax:money(s.openingPit);
  paidSocial+=m.paidSocial;paidHealth+=m.paidHealth;paidFund+=m.paidFund;paidPit+=m.paidPit;
  const liability=taxFor(actualRevenue,paidSocial,paidHealth);
  m.actualTax=max(0n,liability-actualTax);actualTax+=m.actualTax;
  m.cashNet=m.revenue-m.cost-m.paidSocial-m.paidFund-m.paidHealth-m.paidPit;
 }
 const net=revenue-cost-social-fund-health-tax;
 const cashTax=taxFor(revenue,paidSocial,paidHealth);
 return {employment,b2b:{months,revenue,cost,social,fund,health,tax,vat,advanceHealth:months[0].advanceHealth,healthAdjustment:health-advanceTotal,net,advanceTotal,paidSocial,paidHealth,paidFund,paidPit,cashTax,taxSettlement:cashTax-actualTax,cashNet:months.reduce((a,m)=>a+m.cashNet,0n)},difference:net-employment.net,estimated:rules.estimated};

}
function equivalentRates(raw){
 const s=validate(raw);if(!s)return null;
 const rate=money(s.rate),days=BigInt(s.days),hours=BigInt(s.hours);
 if(s.unit==="month")return {month:rate,day:round(rate*12n,days),hour:round(rate*12n,days*hours)};
 if(s.unit==="day")return {month:round(rate*days,12n),day:rate,hour:round(rate,hours)};
 return {month:round(rate*hours*days,12n),day:rate*hours,hour:rate};
}
function breakEven(raw){
 const s=validate(raw);if(!s||s.days===s.leave)return null;
 const target=calculate(s).employment.net;
 const scenario={...s,equal:false,unit:"hour",currency:"PLN",fx:"1"};
 const at=n=>calculate({...scenario,rate:`${n/100n}.${String(n%100n).padStart(2,"0")}`}).b2b;
 const limit=100000000n;
 // Net is monotonic within each health band, but drops at band boundaries.
 const first=(lo,hi,predicate)=>{while(lo<hi){const mid=(lo+hi)/2n;if(predicate(mid))hi=mid;else lo=mid+1n;}return lo;};
 let lo=0n;
 for(const health of RULES[s.year].health){
  const boundary=first(lo,limit,n=>at(n).health>health*12n);
  const hi=at(boundary).health>health*12n?boundary-1n:boundary;
  if(hi>=lo&&at(hi).net>=target){const rate=first(lo,hi,n=>at(n).net>=target);return rate;}
  lo=boundary;if(lo>=limit)break;
 }
 return null;
}
function encode(s){const valid=validate(s);if(!valid)throw Error("Invalid scenario");return "#it-v1="+encodeURIComponent(JSON.stringify(valid));}
function decode(hash){try{if(!hash.startsWith("#it-v1=")||hash.length>4096)return null;return validate(JSON.parse(decodeURIComponent(hash.slice(7))));}catch{return null;}}
root.ITCalculator={RULES,DEFAULT,calculate,breakEven,equivalentRates,validate,encode,decode,money,calendarDays};
})(globalThis);


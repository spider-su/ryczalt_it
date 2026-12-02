import type { ObligationKey } from "./monthlyPaymentStatus";
const floor=Math.floor;
function easter(year:number):Date {
 const a=year%19,b=floor(year/100),c=year%100,d=floor(b/4),e=b%4,f=floor((b+8)/25),g=floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=floor((a+11*h+22*l)/451);
 return new Date(year,floor((h+l-7*m+114)/31)-1,(h+l-7*m+114)%31+1,9);
}
function holiday(date:Date):boolean {
 const fixed=["1-1","1-6","5-1","5-3","8-15","11-1","11-11","12-24","12-25","12-26"];
 if(fixed.includes((date.getMonth()+1)+"-"+date.getDate()))return true;
 const base=easter(date.getFullYear());
 return [0,1,49,60].some(offset=>{const day=new Date(base);day.setDate(day.getDate()+offset);return day.getMonth()===date.getMonth()&&day.getDate()===date.getDate();});
}
/** Port of backend ObligationDueDateCalculator for monthly JDG obligations. */
export function taxDeadline(month:string,key:ObligationKey):Date {
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error("Invalid tax month");
 const date=new Date(Number(month.slice(0,4)),Number(month.slice(5)),key==="vat"?25:20,9);
 while(date.getDay()===0||date.getDay()===6||holiday(date))date.setDate(date.getDate()+1);
 return date;
}
export function localTaxReminderDates(now=new Date(),months=12):{month:string;key:ObligationKey;date:Date}[]{
 const result:{month:string;key:ObligationKey;date:Date}[]=[];
 for(let offset=-1;offset<months;offset++){
  const period=new Date(now.getFullYear(),now.getMonth()+offset,1);
  const month=period.getFullYear()+"-"+String(period.getMonth()+1).padStart(2,"0");
  if(month<"2026-01")continue;
  for(const key of ["pit","vat","zus"] as const){
   const date=taxDeadline(month,key);date.setDate(date.getDate()-3);
   if(date>now)result.push({month,key,date});
  }
 }
 return result;
}

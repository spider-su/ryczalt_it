const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const context={};vm.runInNewContext(fs.readFileSync(new URL("../../main/resources/static/js/it-calculator.js", "file://"+__filename),"utf8"),context);
const {DEFAULT,calculate,equivalentRates,encode,decode}=context.ITCalculator;
test("shared reference scenario with qualifying employment and 150 PLN expenses",()=>{
 const r=calculate({...DEFAULT,leave:0,insurance:"employment",prior:"300000"});
 assert.equal(r.b2b.revenue,30000000n);assert.equal(r.b2b.cost,180000n);assert.equal(r.b2b.health,996696n);assert.equal(r.b2b.social,0n);
});
test("annual employment cap and progressive tax",()=>{const r=calculate({...DEFAULT,salary:"25000"}).employment;assert.equal(r.social,3917076n);assert.equal(r.annual,30000000n);assert.ok(r.tax>1080000n);});
test("equal employer cost and unpaid leave",()=>{const r=calculate({...DEFAULT,equal:true});assert.equal(r.b2b.revenue,r.employment.employer);assert.ok(calculate(DEFAULT).b2b.revenue<calculate({...DEFAULT,leave:0}).b2b.revenue);});
test("versioned share links reject invalid scenarios",()=>{assert.equal(decode(encode(DEFAULT)).rate,DEFAULT.rate);assert.equal(decode("#it-v1=bad"),null);assert.equal(calculate({...DEFAULT,leave:300}),null);});

test("B2B hourly, daily and monthly rates convert using the selected work calendar and hours",()=>{
 const assertRates=(actual,expected)=>{for(const unit of ["month","day","hour"])assert.equal(actual[unit],expected[unit],`${unit} equivalent`);};
 const monthly=equivalentRates(DEFAULT);
 assertRates(monthly,{month:2500000n,day:118577n,hour:14822n});
 const daily=equivalentRates({...DEFAULT,unit:"day",rate:"1200"});
 assertRates(daily,{month:2530000n,day:120000n,hour:15000n});
 const hourly=equivalentRates({...DEFAULT,unit:"hour",rate:"150",hours:7});
 assertRates(hourly,{month:2213750n,day:105000n,hour:15000n});
 const custom=equivalentRates({...DEFAULT,unit:"day",rate:"1000",calendar:"custom",days:250,hours:7});
 assertRates(custom,{month:2083333n,day:100000n,hour:14286n});
});

test("2026 calendar and monthly totals",()=>{const {calendarDays}=context.ITCalculator;assert.deepEqual(Array.from(calendarDays("holidays")),[20,20,22,21,20,21,23,21,22,22,20,21]);assert.deepEqual(Array.from(calendarDays("weekdays")),[22,20,22,22,21,22,23,21,22,22,21,23]);assert.equal(calendarDays("weekdays").reduce((a,b)=>a+b),261);assert.equal(calendarDays("holidays")[11],21);assert.equal(calendarDays("weekdays")[7]-calendarDays("holidays")[7],0);assert.equal(calendarDays("weekdays")[4]-calendarDays("holidays")[4],1);assert.equal(calendarDays("weekdays")[10]-calendarDays("holidays")[10],1);assert.equal(calendarDays("weekdays")[11]-calendarDays("holidays")[11],2);for(const calendar of ["holidays","weekdays","custom"])for(const unit of ["month","day","hour"])for(const equal of [true,false]){const r=calculate({...DEFAULT,calendar,unit,equal});for(const [key,months] of [["b2b",r.b2b.months],["employment",r.employment.months]]){assert.equal(months.length,12);for(const field of ["net","tax","social","health"])assert.equal(months.reduce((a,m)=>a+m[field],0n),r[key][field]+(key==="employment"&&field==="net"?r.employment.settlement:key==="employment"&&field==="tax"?-r.employment.settlement:0n));}assert.equal(r.b2b.months.reduce((a,m)=>a+m.leave,0),20);assert.equal(r.b2b.months.reduce((a,m)=>a+m.revenue,0n),r.b2b.revenue);}});

test("ryczałt PIT deducts only half of health contributions paid",()=>{
 const r=calculate({...DEFAULT,leave:0,insurance:"employment",rate:"25000"}).b2b;
 const deductibleHealth=(r.health+1n)/2n;
 const base=(r.revenue-deductibleHealth+50n)/100n*100n;
 assert.equal(r.tax,(base/100n*12n+50n)/100n*100n);
 assert.equal(r.months.reduce((sum,m)=>sum+m.tax,0n),r.tax);
});

test("health contribution bands use annual revenue after social contributions and reconcile",()=>{
 const at60000=calculate({...DEFAULT,rate:"5000",leave:0,insurance:"employment"}).b2b;
 const above60000=calculate({...DEFAULT,rate:"5000.01",leave:0,insurance:"employment"}).b2b;
 const at300000=calculate({...DEFAULT,rate:"25000",leave:0,insurance:"employment"}).b2b;
 const above300000=calculate({...DEFAULT,rate:"25000.01",leave:0,insurance:"employment",prior:"300000"}).b2b;
 assert.equal(at60000.revenue,6000000n);
 assert.equal(at60000.health,49835n*12n);
 assert.equal(above60000.health,83058n*12n);
 assert.equal(at300000.revenue,30000000n);
 assert.equal(at300000.health,83058n*12n);
 assert.equal(above300000.health,149504n*12n);
 assert.equal(above300000.healthAdjustment,(149504n-83058n)*12n);
});

test("zero income and zero rate remain valid with fixed annual contributions",()=>{
 const r=calculate({...DEFAULT,rate:"0",salary:"0",cost:"0",leave:0});
 assert.equal(r.b2b.revenue,0n);
 assert.equal(r.b2b.tax,0n);
 assert.equal(r.employment.tax,0n);
 assert.equal(r.employment.net,0n);
});

test("monthly vacation allocation validates, reconciles and survives a share link",()=>{
 const leaveByMonth=[0,0,0,0,10,0,0,10,0,0,0,0];
 const scenario={...DEFAULT,leave:20,leaveAllocation:"monthly",leaveByMonth};
 const r=calculate(scenario);
 assert.ok(r);
 assert.deepEqual(Array.from(r.b2b.months,m=>m.leave),leaveByMonth);
 assert.equal(r.b2b.months.reduce((sum,m)=>sum+m.leave,0),20);
 assert.deepEqual(Array.from(decode(encode(scenario)).leaveByMonth),leaveByMonth);
 assert.equal(calculate({...scenario,leave:19}),null);
});

test("v1 links from before monthly vacation controls keep their calendar and defaults",()=>{
 const legacy={...DEFAULT,days:250};
 delete legacy.calendar;
 delete legacy.leaveAllocation;
 delete legacy.leaveByMonth;
 const restored=decode("#it-v1="+encodeURIComponent(JSON.stringify(legacy)));
 assert.equal(restored.calendar,"custom");
 assert.equal(restored.days,250);
 assert.equal(restored.leaveAllocation,"proportional");
 assert.equal(restored.leaveByMonth,null);
});


test("January payroll uses PIT-2 monthly rather than annual allowance",()=>{
 const r=calculate({...DEFAULT,salary:"25000"}).employment;
 assert.equal(r.months[0].tax,225900n);
 assert.equal(r.months[0].net,1737197n);
 assert.equal(calculate({...DEFAULT,pit2:false}).employment.months[0].tax,255900n);
 assert.equal(r.withheld+r.settlement,r.tax);
});
test("all leave cannot produce equal-budget revenue",()=>assert.equal(calculate({...DEFAULT,equal:true,leave:253}).b2b.revenue,0n));
test("annual and cash health reconcile, with monthly payments shifted",()=>{
 const b=calculate({...DEFAULT,rate:"10000",leave:0,prior:"0",openingHealth:"498.35"}).b2b;
 assert.equal(b.advanceTotal,49835n*12n);
 assert.equal(b.healthAdjustment,398676n);
 assert.equal(b.months[0].paidHealth,49835n);
 assert.equal(b.months[1].paidHealth,b.months[0].advanceHealth);
 assert.equal(b.months[1].paidPit,b.months[0].actualTax);
 assert.equal(b.months.reduce((sum,m)=>sum+m.cashNet,0n),b.cashNet);
});
test("2027 forecast and calendar; 2026 employment calendar",()=>{
 const {calendarDays}=context.ITCalculator;
 assert.equal(calendarDays("employment",undefined,2026).reduce((a,b)=>a+b),251);
 assert.equal(calendarDays("holidays",undefined,2027).reduce((a,b)=>a+b),253);
 assert.equal(calculate({...DEFAULT,year:2027}).estimated,true);
 assert.equal(calculate({...DEFAULT,year:2026}).estimated,false);
});
test("rates, currency, VAT and preferential contributions",()=>{
 const b=calculate({...DEFAULT,rate:"1000",currency:"EUR",fx:"4.25",cost:"100",vatDeduction:"50",leave:0,insurance:"preferential",taxRate:"8.5"}).b2b;
 assert.equal(b.revenue,5100000n);
 assert.equal(b.cost,11150n*12n);
 assert.equal(b.vat, (97750n-1150n)*12n);
 assert.equal(b.fund,0n);
 assert.equal(calculate({...DEFAULT,insurance:"start"}).b2b.months[0].social,0n);
});
test("break-even is the first sufficient hourly rate",()=>{
 const s={...DEFAULT,leave:20};
 const rate=context.ITCalculator.breakEven(s);
 assert.ok(rate>0n);
 const calc=n=>calculate({...s,unit:"hour",rate:String(Number(n)/100)}).difference;
 assert.ok(calc(rate)>=0n);
 assert.ok(calc(rate-1n)<0n);
});

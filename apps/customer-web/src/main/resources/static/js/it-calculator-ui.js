(()=>{"use strict";const api=globalThis.ITCalculator,form=document.getElementById("it-form");if(!api||!form)return;
const by=id=>document.getElementById(id),keys=Object.keys(api.DEFAULT).filter(k=>k!=="v");
const fields=Object.fromEntries(keys.map(k=>[k,form.elements.namedItem(k)]));
const fmt=n=>new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN",maximumFractionDigits:2}).format(Number(n)/100);
const read=()=>({v:1,...Object.fromEntries(keys.map(k=>[k,typeof api.DEFAULT[k]==="boolean"?fields[k].checked:typeof api.DEFAULT[k]==="number"?Number(fields[k].value):fields[k].value]))});
const apply=s=>keys.forEach(k=>{if(typeof s[k]==="boolean")fields[k].checked=s[k];else fields[k].value=s[k];});
function update(){
 const s=read();if(s.calendar!=="custom"){s.days=api.calendarDays(s.calendar).reduce((a,b)=>a+b,0);fields.days.value=s.days;}fields.days.disabled=s.calendar!=="custom";const r=api.calculate(s);by("it-month-section").hidden=!r;by("it-error").hidden=!!r;by("it-values").hidden=!r;if(!r)return;
 const b=r.b2b,u=r.employment;
 by("it-b2b-month").textContent=fmt(b.net/12n);by("it-uop-month").textContent=fmt(u.net/12n);
 by("it-b2b-year").textContent=fmt(b.net)+" / rok";by("it-uop-year").textContent=fmt(u.net)+" / rok";by("it-difference").textContent=fmt(r.difference);
 const max=Math.max(1,Number(b.net),Number(u.net));by("it-b2b-bar").style.width=Math.max(0,Number(b.net)/max*100)+"%";by("it-uop-bar").style.width=Math.max(0,Number(u.net)/max*100)+"%";
 const rows=[["Przychód / brutto",b.revenue,u.annual],["Koszty działalności",b.cost,0n],["Składki społeczne i fundusze",b.social+b.fund,u.social],["Zdrowotna",b.health,u.health],["PIT",b.tax,u.tax],["Na rękę",b.net,u.net],["Budżet firmy (bez VAT)",b.revenue,u.employer]];
 const table=by("it-breakdown");table.replaceChildren();for(const row of rows){const tr=document.createElement("tr");for(const value of row){const cell=document.createElement("td");cell.textContent=typeof value==="bigint"?fmt(value):value;tr.append(cell);}table.append(tr);}
 const monthly=by("it-months");monthly.replaceChildren();const monthRows=b.months.map((m,i)=>[new Intl.DateTimeFormat("pl-PL",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(2026,i,1))),m.days,m.leave,m.work,m.revenue,m.social+m.fund+m.health,m.tax,m.net,u.months[i].tax,u.months[i].net]);monthRows.push(["Razem",s.days,s.leave,s.days-s.leave,b.revenue,b.social+b.fund+b.health,b.tax,b.net,u.tax,u.net]);for(const row of monthRows){const tr=document.createElement("tr");for(const value of row){const td=document.createElement("td");td.textContent=typeof value==="bigint"?fmt(value):value;tr.append(td);}monthly.append(tr);}
 by("it-health").textContent="Zdrowotna B2B wg końcowego progu: "+fmt(b.health/12n)+" / mies. Różnica względem zaliczek wg przyjętego progu: "+fmt(b.healthAdjustment)+".";
}
function restore(){const hash=location.hash;if(hash.startsWith("#it-v1=")){const saved=api.decode(hash);if(!saved){by("it-error").hidden=false;by("it-values").hidden=true;by("it-month-section").hidden=true;return;}apply(saved);}update();}
form.addEventListener("input",update);form.addEventListener("submit",e=>e.preventDefault());
by("it-share").addEventListener("click",async()=>{const s=api.validate(read());if(!s)return;const url=new URL(location.href);url.hash=api.encode(s);try{await navigator.clipboard.writeText(url.href);by("it-share-status").textContent="Skopiowano link.";}catch{by("it-share-status").textContent=url.href;}});
window.addEventListener("hashchange",restore);restore();
})();
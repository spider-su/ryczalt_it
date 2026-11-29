/** Fetch historical public NBP table A FX quotes directly on the phone.
 * Matches the backend convention: use last published table on/before the
 * business day preceding the accounting date.
 */
export type NbpVerifiedRate = { currency: "EUR" | "USD"; rateScaled: string; effectiveDate: string; requestedDate: string };
export function priorBusinessDay(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Invalid invoice date");
  const parsed = new Date(date + "T12:00:00Z");
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date)
    throw Error("Invalid invoice date");
  parsed.setUTCDate(parsed.getUTCDate() - 1);
  while (parsed.getUTCDay() === 0 || parsed.getUTCDay() === 6)
    parsed.setUTCDate(parsed.getUTCDate() - 1);
  return parsed.toISOString().slice(0,10);
}
export function netPlnFromNbp(netMinor: string, rateScaled: string): string {
  if (!/^-?\d+$/.test(netMinor) || !/^\d+$/.test(rateScaled) || BigInt(rateScaled) <= 0n)
    throw Error("Invalid NBP conversion input");
  const net=BigInt(netMinor);
  const magnitude=net<0n?-net:net;
  const rounded=(magnitude*BigInt(rateScaled)+5000n)/10000n;
  return (net<0n?-rounded:rounded).toString();
}
export async function fetchNbpRate(currency: string, invoiceDate: string,
    transport: typeof fetch = fetch): Promise<NbpVerifiedRate> {
  if (currency !== "EUR" && currency !== "USD")
    throw Error("NBP automatic conversion supports EUR and USD");
  const requestedDate = priorBusinessDay(invoiceDate);
  const start = new Date(requestedDate+"T12:00:00Z");
  start.setUTCDate(start.getUTCDate()-14);
  const from = start.toISOString().slice(0,10);
  const url = `https://api.nbp.pl/api/exchangerates/rates/a/${currency}/${from}/${requestedDate}/?format=json`;
  const response = await transport(url, { headers: { Accept:"application/json" } });
  if (!response.ok) throw Error(`NBP HTTP ${response.status}`);
  const data = await response.json() as { rates?: {effectiveDate?:string;mid?:number}[] };
  const rates=(data.rates??[]).filter(r=>r.effectiveDate &&
    r.effectiveDate>=from && r.effectiveDate<=requestedDate && typeof r.mid==="number" &&
    Number.isFinite(r.mid) && r.mid>0).sort((a,b)=>b.effectiveDate!.localeCompare(a.effectiveDate!));
  const rate=rates[0];
  if (!rate || !rate.effectiveDate || rate.mid===undefined) throw Error("NBP did not return valid rate");
  const rateScaled=Math.round(rate.mid*10000).toString();
  if (BigInt(rateScaled)<=0n) throw Error("Invalid NBP exchange rate");
  return { currency, rateScaled, effectiveDate:rate.effectiveDate, requestedDate };
}

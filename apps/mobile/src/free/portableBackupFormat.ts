/** Explicit allowlist: credentials, sync tokens, and arbitrary paths are never portable. */
export function portablePath(path:string):boolean {
 return /^(?:supplier-vat-rules|correction-links)\.json$/.test(path) ||
 /^settings\/\d{4}-(0[1-9]|1[0-2])\.json$/.test(path) ||
 /^\d{4}\/(0[1-9]|1[0-2])\/(?:manual-invoices|taxes|payment-status|obligation-payments|invoice-review)\.json$/.test(path) ||
 /^\d{4}\/(0[1-9]|1[0-2])\/invoices\/[A-Za-z0-9-]{1,160}\.json$/.test(path);
}
export function encryptedPath(path:string):boolean {
 return /(?:^|\/)(?:supplier-vat-rules|correction-links|invoice-review)\.json$/.test(path);
}
export type PortableBackup={version:1;nip:string;createdAt:string;files:Record<string,string>};
export function parseBackup(raw:string,nip:string):PortableBackup {
 if(raw.length>50_000_000)throw Error("Kopia jest zbyt duża");
 const v=JSON.parse(raw) as PortableBackup;
 if(!v||v.version!==1||v.nip!==nip||!/^\d{10}$/.test(nip)||!v.files||typeof v.files!=="object"||Array.isArray(v.files)||!Number.isFinite(Date.parse(v.createdAt)))throw Error("Nieprawidłowa kopia lub inny NIP");
 for(const [path,value] of Object.entries(v.files)){
  if(!portablePath(path)||typeof value!=="string")throw Error("Nieobsługiwany plik kopii");
  const parsed:unknown=JSON.parse(value);
  if(!parsed||typeof parsed!=="object")throw Error("Nieprawidłowe dane kopii");
 }
 return v;
}

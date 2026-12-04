import {describe,it,expect} from "vitest";
import {parseBackup,portablePath,encryptedPath} from "./portableBackupFormat";
describe("portable backup",()=>{
 it("allows accounting records but excludes credentials, traversal and sync markers",()=>{
 expect(portablePath("2027/01/manual-invoices.json")).toBe(true);
 expect(portablePath("2026/01/invoices/abc-123.json")).toBe(true);
 for(const p of ["../company.json","2026/01/sync.json","token.json","2026/01/invoices/../../token.json"])expect(portablePath(p)).toBe(false);
 expect(encryptedPath("2026/01/invoice-review.json")).toBe(true);
 });
 it("rejects another taxpayer or unsafe paths",()=>{
 const b={version:1,nip:"1234567890",createdAt:"2026-12-04T00:00:00Z",files:{"2026/01/taxes.json":"{}"}};
 expect(parseBackup(JSON.stringify(b),b.nip)).toEqual(b);
 expect(()=>parseBackup(JSON.stringify(b),"0000000000")).toThrow();
 expect(()=>parseBackup(JSON.stringify({...b,files:{"../secret.json":"{}"}}),b.nip)).toThrow();
 });
});

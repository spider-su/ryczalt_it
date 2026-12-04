import * as FS from "expo-file-system/legacy";
import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import { validateSupplierRule, type SupplierVatRule, type SupplierVatRules } from "./purchaseVatRules";

type StorageCipher = {
  encryptInvoiceRecord(plaintext: string, context: string): Promise<string>;
  decryptInvoiceRecord(payload: string, context: string): Promise<string>;
};
function cipher(): StorageCipher {
  const native = requireOptionalNativeModule<StorageCipher>("RyczaltKsefCrypto");
  if (Platform.OS !== "android" || !native) throw new Error("Secure supplier storage unavailable");
  return native;
}
function file(nip: string): string {
  if (!/^\d{10}$/.test(nip) || !FS.documentDirectory) throw new Error("Invalid taxpayer context");
  return FS.documentDirectory + "RyczaltIT/" + nip + "/supplier-vat-rules.json";
}
export function validateSupplierVatRules(rules: unknown): asserts rules is SupplierVatRules {
  if (!rules || typeof rules !== "object" || Array.isArray(rules)) throw Error("Invalid VAT supplier rules");
  for (const [nip, rule] of Object.entries(rules)) {
    if (!rule || typeof rule !== "object" || typeof rule.supplierName !== "string" || typeof rule.supplierNip !== "string") throw Error("Invalid VAT supplier rule");
    validateSupplierRule(rule);
    if (nip !== rule.supplierNip) throw Error("Supplier identifier mismatch");
  }
}
export async function loadSupplierVatRules(nip: string): Promise<SupplierVatRules> {
  const target = file(nip);
  if (!(await FS.getInfoAsync(target)).exists) return {};
  const data = await cipher().decryptInvoiceRecord(await FS.readAsStringAsync(target),
    target.slice(FS.documentDirectory!.length));
  const result = JSON.parse(data) as SupplierVatRules;
  validateSupplierVatRules(result);
  return result;
}
let pending: Promise<unknown> = Promise.resolve();
export function saveSupplierVatRule(nip: string, rule: SupplierVatRule): Promise<SupplierVatRules> {
  const action = async () => {
    validateSupplierRule(rule);
    const target = file(nip);
    const next = { ...await loadSupplierVatRules(nip), [rule.supplierNip]: rule };
    validateSupplierVatRules(next);
    await FS.makeDirectoryAsync(target.slice(0, target.lastIndexOf("/") + 1), { intermediates: true });
    const temp = target + ".tmp";
    await FS.writeAsStringAsync(temp, await cipher().encryptInvoiceRecord(JSON.stringify(next),
      target.slice(FS.documentDirectory!.length)));
    const backup = target + ".bak";
    const existed = (await FS.getInfoAsync(target)).exists;
    if (existed) await FS.moveAsync({ from: target, to: backup });
    try {
      await FS.moveAsync({ from: temp, to: target });
      if (existed) await FS.deleteAsync(backup, { idempotent: true });
    } catch (reason) {
      await FS.deleteAsync(temp, { idempotent: true });
      if (existed && !(await FS.getInfoAsync(target)).exists)
        await FS.moveAsync({ from: backup, to: target });
      throw reason;
    }
    return next;
  };
  const task = pending.then(action);
  pending = task.catch(() => undefined);
  return task;
}

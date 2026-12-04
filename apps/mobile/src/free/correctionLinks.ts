import * as FS from "expo-file-system/legacy";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

type StorageCipher = {
  encryptInvoiceRecord(value: string, context: string): Promise<string>;
  decryptInvoiceRecord(value: string, context: string): Promise<string>;
};
function cipher(): StorageCipher {
  const instance = requireOptionalNativeModule<StorageCipher>("RyczaltKsefCrypto");
  if (Platform.OS !== "android" || !instance) throw new Error("Encrypted correction storage unavailable");
  return instance;
}
function target(nip: string): string {
  if (!/^\d{10}$/.test(nip) || !FS.documentDirectory) throw new Error("Invalid correction storage");
  return FS.documentDirectory + "RyczaltIT/" + nip + "/correction-links.json";
}
export function validateCorrectionLinks(value: unknown): asserts value is Record<string, string> {
  if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("Invalid correction references");
  for (const [id, parent] of Object.entries(value)) {
    if (!/^[A-Za-z0-9-]{1,160}$/.test(id) || typeof parent !== "string" ||
      !/^[A-Za-z0-9-]{1,160}$/.test(parent) || parent === id) throw new Error("Invalid correction reference");
  }
}
/** Encrypted, verified metadata overlay for corrections imported by older versions.
 * Underlying KSeF invoice files are never edited. */
export async function loadCorrectionLinks(nip: string): Promise<Record<string, string>> {
  const path = target(nip);
  if (!(await FS.getInfoAsync(path)).exists) return {};
  const data = await cipher().decryptInvoiceRecord(await FS.readAsStringAsync(path),
    path.slice(FS.documentDirectory!.length));
  const parsed: unknown = JSON.parse(data);
  validateCorrectionLinks(parsed);
  return parsed;
}
export async function saveCorrectionLink(nip: string, id: string, parent: string): Promise<void> {
  validateCorrectionLinks({ [id]: parent });
  const path = target(nip);
  const links = await loadCorrectionLinks(nip);
  if (links[id] && links[id] !== parent) throw new Error("Conflicting KSeF correction metadata");
  if (links[id] === parent) return;
  await FS.makeDirectoryAsync(path.slice(0, path.lastIndexOf("/") + 1), { intermediates: true });
  const next = JSON.stringify({ ...links, [id]: parent });
  const temp = path + ".tmp";
  await FS.writeAsStringAsync(temp, await cipher().encryptInvoiceRecord(next,
    path.slice(FS.documentDirectory!.length)));
  const backup = path + ".bak";
  const exists = (await FS.getInfoAsync(path)).exists;
  if (exists) await FS.moveAsync({ from: path, to: backup });
  try {
    await FS.moveAsync({ from: temp, to: path });
    if (exists) await FS.deleteAsync(backup, { idempotent: true });
  } catch (error) {
    await FS.deleteAsync(temp, { idempotent: true });
    if (exists && !(await FS.getInfoAsync(path)).exists)
      await FS.moveAsync({ from: backup, to: path });
    throw error;
  }
}

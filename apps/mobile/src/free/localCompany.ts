import * as SecureStore from "expo-secure-store";
import * as FS from "expo-file-system/legacy";
import { Platform } from "react-native";
import type { VatCompany } from "./nip";

const KEY = "ryczalt.free.company.v1";
export type LocalCompany = VatCompany & { onboardingPending?: true };

function directory(): string {
  if (Platform.OS === "web" || !FS.documentDirectory)
    throw new Error("Zapis lokalny jest dostępny tylko w aplikacji mobilnej.");
  return FS.documentDirectory + "RyczaltIT/";
}

function parseCompany(raw: string): LocalCompany {
  const company = JSON.parse(raw) as Partial<LocalCompany> | null;
  if (
    !company ||
    typeof company.nip !== "string" ||
    !/^\d{10}$/.test(company.nip) ||
    typeof company.name !== "string" ||
    typeof company.retrievedAt !== "string" ||
    (company.onboardingPending !== undefined && company.onboardingPending !== true)
  )
    throw new Error("Zapisany profil firmy jest nieprawidłowy.");
  return company as LocalCompany;
}

async function writeProfile(root: string, raw: string): Promise<void> {
  await FS.makeDirectoryAsync(root, { intermediates: true });
  const path = root + "company.json";
  const temp = path + ".tmp";
  await FS.writeAsStringAsync(temp, raw);
  try {
    await FS.moveAsync({ from: temp, to: path });
  } catch (reason) {
    await FS.deleteAsync(temp, { idempotent: true });
    throw reason;
  }
}

export async function loadCompany(): Promise<LocalCompany | null> {
  const root = directory();
  const path = root + "company.json";
  const legacy = await SecureStore.getItemAsync(KEY);
  if ((await FS.getInfoAsync(path)).exists) {
    const raw = await FS.readAsStringAsync(path);
    const company = parseCompany(raw);
    if (legacy !== null) {
      if (JSON.stringify(parseCompany(legacy)) !== JSON.stringify(company))
        throw new Error(
          "Niezgodne zapisane profile firmy; dane pozostawiono na urządzeniu.",
        );
      await SecureStore.deleteItemAsync(KEY);
    }
    return company;
  }
  if (legacy === null) return null;
  const company = parseCompany(legacy);
  await writeProfile(root, legacy);
  if ((await FS.readAsStringAsync(path)) !== legacy)
    throw new Error("Nie można zweryfikować zapisu firmy.");
  await SecureStore.deleteItemAsync(KEY);
  return company;
}

export async function saveCompany(company: LocalCompany): Promise<void> {
  // Finish any existing migration before replacing the active profile.
  await loadCompany();
  await writeProfile(directory(), JSON.stringify(company));
}

export async function removeCompany(): Promise<void> {
  const root = directory();
  await SecureStore.deleteItemAsync(KEY);
  await FS.deleteAsync(root + "company.json", { idempotent: true });
  await FS.deleteAsync(root + "company.json.tmp", { idempotent: true });
}

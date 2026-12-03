import * as FS from "expo-file-system/legacy";
export type KsefSyncState = {
  retryAt?: number;
  retryMonth?: string;
  completedAt?: string;
};
function path(nip: string): string {
  if (!/^\d{10}$/.test(nip) || !FS.documentDirectory)
    throw new Error("Invalid KSeF sync storage");
  return FS.documentDirectory + "RyczaltIT/" + nip + "/ksef-sync-state.json";
}
export async function readKsefSyncState(nip: string): Promise<KsefSyncState> {
  const file = path(nip);
  if (!(await FS.getInfoAsync(file)).exists) return {};
  const raw = JSON.parse(await FS.readAsStringAsync(file)) as KsefSyncState;
  const retryAt =
    typeof raw.retryAt === "number" &&
    Number.isFinite(raw.retryAt) &&
    raw.retryAt > 0
      ? raw.retryAt
      : undefined;
  const retryMonth =
    retryAt &&
    typeof raw.retryMonth === "string" &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.retryMonth) &&
    raw.retryMonth >= "2026-01"
      ? raw.retryMonth
      : undefined;
  return {
    ...(retryAt ? { retryAt } : {}),
    ...(retryMonth ? { retryMonth } : {}),
    ...(typeof raw.completedAt === "string" &&
    Number.isFinite(Date.parse(raw.completedAt))
      ? { completedAt: raw.completedAt }
      : {}),
  };
}
export async function writeKsefSyncState(
  nip: string,
  state: KsefSyncState,
): Promise<void> {
  const file = path(nip);
  await FS.makeDirectoryAsync(file.slice(0, file.lastIndexOf("/") + 1), {
    intermediates: true,
  });
  await FS.writeAsStringAsync(file + ".tmp", JSON.stringify(state));
  await FS.moveAsync({ from: file + ".tmp", to: file });
}

import { describe, expect, it, vi } from "vitest";
const storage = vi.hoisted(() => new Map<string,string>());
vi.mock("expo-file-system/legacy", () => ({
  documentDirectory:"file:///test/",
  getInfoAsync: async (p:string) => ({exists:storage.has(p)}),
  readAsStringAsync: async (p:string) => storage.get(p),
  makeDirectoryAsync: async () => {},
  writeAsStringAsync: async (p:string,v:string) => {storage.set(p,v);},
  moveAsync: async ({from,to}:{from:string;to:string}) => {storage.set(to,storage.get(from)!);storage.delete(from);},
}));
import { readKsefSyncState, writeKsefSyncState } from "./ksefSyncState";
describe("durable KSeF synchronization state", () => {
  it("preserves cooldown and last global success independently per taxpayer", async () => {
    const state = {retryAt: Date.now()+3600000,completedAt:"2026-12-01T10:00:00Z"};
    await writeKsefSyncState("1111111111",state);
    expect(await readKsefSyncState("1111111111")).toEqual(state);
    expect(await readKsefSyncState("2222222222")).toEqual({});
    await writeKsefSyncState("1111111111",{completedAt:state.completedAt});
    expect(await readKsefSyncState("1111111111")).toEqual({completedAt:state.completedAt});
  });
});

it("restores a paused month import without turning it into a history import", async () => {
  const nip = "3333333333";
  const retryAt = Date.now() + 60_000;
  await writeKsefSyncState(nip, { retryAt, retryMonth: "2026-11" });
  expect(await readKsefSyncState(nip)).toEqual({ retryAt, retryMonth: "2026-11" });
  await writeKsefSyncState(nip, { retryAt, retryMonth: "2026-00" });
  expect(await readKsefSyncState(nip)).toEqual({ retryAt });
  await writeKsefSyncState(nip, { retryMonth: "2026-11" });
  expect(await readKsefSyncState(nip)).toEqual({});
});

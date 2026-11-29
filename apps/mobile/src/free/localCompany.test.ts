import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ secure: null as string | null, file: null as string | null, rejectWrite: false, temp: null as string | null }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: vi.fn(async () => state.secure),
  setItemAsync: vi.fn(async (_key: string, value: string) => { if (state.rejectWrite) throw new Error("failed"); state.secure = value; }),
  deleteItemAsync: vi.fn(async () => { state.secure = null; }),
}));
vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///test/",
  getInfoAsync: vi.fn(async () => ({exists: state.file !== null})),
  readAsStringAsync: vi.fn(async () => state.file),
  makeDirectoryAsync: vi.fn(async () => {}),
  writeAsStringAsync: vi.fn(async (_path: string, raw: string) => { if (state.rejectWrite) throw new Error("failed"); state.temp = raw; }),
  moveAsync: vi.fn(async () => { state.file = state.temp; state.temp = null; }),
  deleteAsync: vi.fn(async () => { state.temp = null; }),
}));
import { loadCompany } from "./localCompany";
const profile = JSON.stringify({ nip: "8133703437", name: "Sample", retrievedAt: "2026-01-01T00:00:00Z" });
beforeEach(() => { state.secure = null; state.file = null; state.rejectWrite = false; });
describe("company migration", () => {
  it("copies the SecureStore profile to JSON and removes the old copy", async () => {
    state.secure = profile;
    expect(await loadCompany()).toMatchObject({nip: "8133703437"});
    expect(state.file).toBe(profile);
    expect(state.secure).toBeNull();
  });
  it("preserves the old profile if the JSON write fails", async () => {
    state.secure = profile; state.rejectWrite = true;
    await expect(loadCompany()).rejects.toThrow("failed");
    expect(state.secure).toBe(profile);
  });
  it("preserves conflicting valid profiles for recovery", async () => {
    state.file = profile; state.secure = JSON.stringify({ nip: "1234567890", name: "Other", retrievedAt: "2026-01-01T00:00:00Z" });
    await expect(loadCompany()).rejects.toThrow("Niezgodne");
    expect(state.file).toBe(profile);
  });
});

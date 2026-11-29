import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  inferMonthPaid,
  loadManualMonthPaid,
  saveManualMonthPaid,
} from "./monthlyPaymentStatus";

const files = new Map<string, string>();
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///test/",
  getInfoAsync: async (path: string) => ({ exists: files.has(path) }),
  readAsStringAsync: async (path: string) => files.get(path),
  writeAsStringAsync: async (path: string, value: string) => {
    files.set(path, value);
  },
  makeDirectoryAsync: async () => {},
  moveAsync: async ({ from, to }: { from: string; to: string }) => {
    const value = files.get(from);
    if (value === undefined) throw new Error("Missing temporary file");
    files.set(to, value);
    files.delete(from);
  },
  deleteAsync: async (path: string) => {
    files.delete(path);
  },
}));

describe("month payment status", () => {
  beforeEach(() => files.clear());

  it("defaults to paid only when the calendar month is strictly more than two months old", () => {
    expect(inferMonthPaid("2026-08", "2026-11")).toBe(true);
    expect(inferMonthPaid("2026-09", "2026-11")).toBe(false);
    expect(inferMonthPaid("2026-11", "2026-11")).toBe(false);
    expect(inferMonthPaid("2026-12", "2026-11")).toBe(false);
  });

  it("applies the same boundary across January", () => {
    expect(inferMonthPaid("2026-10", "2027-01")).toBe(true);
    expect(inferMonthPaid("2026-11", "2027-01")).toBe(false);
  });

  it("stores and removes manual marks by company and month", async () => {
    await saveManualMonthPaid("8133703437", "2026-10", true);
    expect(await loadManualMonthPaid("8133703437", "2026-10")).toBe(true);
    expect(await loadManualMonthPaid("8133703437", "2026-09")).toBe(false);
    expect(await loadManualMonthPaid("1234567890", "2026-10")).toBe(false);
    await saveManualMonthPaid("8133703437", "2026-10", false);
    expect(await loadManualMonthPaid("8133703437", "2026-10")).toBe(false);
  });
});

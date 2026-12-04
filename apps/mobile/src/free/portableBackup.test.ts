import { beforeEach, describe, expect, it, vi } from "vitest";

const { files, fail } = vi.hoisted(() => ({
  files: new Map<string, string>(),
  fail: { move: "" },
}));

vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///test/",
  getInfoAsync: async (path: string) => ({ exists: files.has(path) }),
  readAsStringAsync: async (path: string) => files.get(path),
  makeDirectoryAsync: async () => {},
  writeAsStringAsync: async (path: string, value: string) => void files.set(path, value),
  moveAsync: async ({ from, to }: { from: string; to: string }) => {
    if (to.endsWith(fail.move) && fail.move) throw new Error("Write interrupted");
    files.set(to, files.get(from)!);
    files.delete(from);
  },
  deleteAsync: async (path: string) => void files.delete(path),
}));
vi.mock("expo-modules-core", () => ({
  requireOptionalNativeModule: () => ({
    encryptInvoiceRecord: async (value: string) => "v1:" + value,
    decryptInvoiceRecord: async (value: string) => value.slice(3),
  }),
}));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("./localCompany", () => ({ loadCompany: async () => ({ nip: "1111111111" }) }));
vi.mock("./jsonInvoiceLedger", () => ({ readInvoiceLedger: async () => ({ invoices: [] }) }));

import { restoreBackup } from "./portableBackup";

const nip = "1111111111";
const root = "file:///test/RyczaltIT/" + nip + "/";
const taxes = { month: "2026-09", openingVatMinor: "0", paidZusSocialMinor: "0", paidZusHealthMinor: "100" };
const records = {
  "2026/09/taxes.json": taxes,
  "2026/09/payment-status.json": { paid: true },
  "2026/09/obligation-payments.json": { pit: "100" },
  "2026/09/invoice-review.json": { A: { ksefId: "A", direction: "issued", accountingMonth: "2026-09" } },
  "supplier-vat-rules.json": { "2222222222": { supplierNip: "2222222222", supplierName: "Dostawca testowy", category: "vehicle" } },
  "correction-links.json": { B: "A" },
};

function backup(values: Record<string, unknown> = records, company = nip) {
  return JSON.stringify({
    version: 1,
    nip: company,
    createdAt: "2026-12-01T00:00:00Z",
    files: Object.fromEntries(Object.entries(values).map(([path, value]) => [path, JSON.stringify(value)])),
  });
}

describe("portable restore", () => {
  beforeEach(() => {
    files.clear();
    fail.move = "";
  });

  it("restores records, re-encrypts native files and can safely retry the same backup", async () => {
    expect(await restoreBackup(nip, backup())).toBe(6);
    expect(files.get(root + "supplier-vat-rules.json")).toMatch(/^v1:/);
    expect(files.get(root + "2026/09/taxes.json")).toBe(JSON.stringify(taxes));
    expect(await restoreBackup(nip, backup())).toBe(0);
  });

  it.each([
    ["2026/09/taxes.json", { ...taxes, month: "2026-10" }],
    ["2026/09/taxes.json", { ...taxes, openingVatMinor: 0 }],
    ["2026/09/payment-status.json", { paid: false }],
    ["2026/09/obligation-payments.json", { vat: "-" }],
    ["2026/09/invoice-review.json", { A: { ksefId: "B", direction: "issued", accountingMonth: "2026-09" } }],
    ["supplier-vat-rules.json", { "2222222222": { supplierNip: "3333333333", supplierName: "Test", category: "general" } }],
    ["correction-links.json", { A: "A" }],
  ])("rejects malformed %s before writing any file", async (path, value) => {
    await expect(restoreBackup(nip, backup({ ...records, [path]: value }))).rejects.toThrow();
    expect(files.size).toBe(0);
  });

  it("does not overwrite a conflict and rolls back a failed publish", async () => {
    files.set(root + "2026/09/obligation-payments.json", '{"pit":"999"}');
    await expect(restoreBackup(nip, backup())).rejects.toThrow(/Konflikt/);
    expect([...files.values()]).toEqual(['{"pit":"999"}']);
    files.clear();
    fail.move = "obligation-payments.json";
    await expect(restoreBackup(nip, backup())).rejects.toThrow("Write interrupted");
    expect(files.size).toBe(0);
  });
});

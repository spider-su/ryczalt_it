import { describe, expect, it } from "vitest";
import { monthEndReminderDates, reminderRoute } from "./monthEndReminderDates";
describe("month end invoice reminders", () => {
  it("uses the last actual day of each calendar month at 09:00", () => {
    const result = monthEndReminderDates(new Date(2027,0,1), 4);
    expect(result.map(item => [item.month,item.date.getDate(),item.date.getHours()])).toEqual([
      ["2027-01",31,9],["2027-02",28,9],["2027-03",31,9],["2027-04",30,9]
    ]);
  });
  it("handles leap years and skips an already elapsed reminder", () => {
    const result = monthEndReminderDates(new Date(2028,0,31,10),3);
    expect(result.map(item => [item.month,item.date.getDate()])).toEqual([["2028-02",29],["2028-03",31]]);
  });
  it("crosses the year boundary", () => {
    expect(monthEndReminderDates(new Date(2026,11,1),2).map(item=>item.month)).toEqual(["2026-12","2027-01"]);
  });
});

it("routes scheduled reminder taps only for the active company and a supported month", () => {
  const nip = "1111111111";
  const prefix = `ryczalt-it-month-end:${nip}`;
  expect(reminderRoute(`${prefix}:2026-11:vat:100`, nip, "2026-12"))
    .toEqual({ month: "2026-11", obligation: "vat" });
  expect(reminderRoute(`${prefix}:2026-12:100`, nip, "2026-12"))
    .toEqual({ month: "2026-12", obligation: null });
  for (const identifier of [
    `${prefix}:2027-01:pit:100`, `${prefix}:2026-00:pit:100`,
    `${prefix}:2026-11:other:100`, `${prefix}:2026-11:vat:100:extra`,
    "ryczalt-it-month-end:2222222222:2026-11:vat:100",
  ]) {
    expect(reminderRoute(identifier, nip, "2026-12")).toBeNull();
  }
});

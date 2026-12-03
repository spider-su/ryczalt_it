/** Local calendar dates; unlike a fixed day 31 trigger, also covers February. */
export const MONTH_END_REMINDER_HOUR = 9;
export function monthEndReminderDates(
  now = new Date(),
  months = 12,
): { month: string; date: Date }[] {
  const result: { month: string; date: Date }[] = [];
  for (let offset = 0; offset < months; offset++) {
    const date = new Date(
      now.getFullYear(),
      now.getMonth() + offset + 1,
      0,
      MONTH_END_REMINDER_HOUR,
    );
    if (date <= now) continue;
    result.push({
      month:
        String(date.getFullYear()) +
        "-" +
        String(date.getMonth() + 1).padStart(2, "0"),
      date,
    });
  }
  return result;
}

export const MONTH_END_REMINDER_KIND = "ryczalt-it-month-end";

export function reminderRoute(
  identifier: string,
  nip: string,
  latestMonth: string,
): { month: string; obligation: "pit" | "vat" | "zus" | null } | null {
  const [kind, owner, month, key, time, extra] = identifier.split(":");
  if (
    kind !== MONTH_END_REMINDER_KIND ||
    owner !== nip ||
    !month ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
    month < "2026-01" ||
    month > latestMonth ||
    extra !== undefined
  )
    return null;
  if (key && /^\d+$/.test(key) && time === undefined)
    return { month, obligation: null };
  if (
    (key === "pit" || key === "vat" || key === "zus") &&
    time &&
    /^\d+$/.test(time)
  )
    return { month, obligation: key };
  return null;
}

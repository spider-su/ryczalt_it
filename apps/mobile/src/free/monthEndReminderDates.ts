/** Local calendar dates; unlike a fixed day 31 trigger, also covers February. */
export const MONTH_END_REMINDER_HOUR = 9;
export function monthEndReminderDates(now = new Date(), months = 12): { month: string; date: Date }[] {
  const result: { month: string; date: Date }[] = [];
  for (let offset = 0; offset < months; offset++) {
    const date = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0, MONTH_END_REMINDER_HOUR);
    if (date <= now) continue;
    result.push({ month: String(date.getFullYear()) + "-" + String(date.getMonth()+1).padStart(2,"0"), date });
  }
  return result;
}

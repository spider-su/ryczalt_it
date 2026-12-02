import {describe,it,expect} from "vitest";
import {taxDeadline,localTaxReminderDates} from "./taxDeadlines";
describe("backend-compatible monthly deadlines",()=>{
 it("moves weekend and Christmas deadlines to a working day",()=>{
  expect(taxDeadline("2026-11","pit").getDate()).toBe(21);
  expect(taxDeadline("2026-11","vat").getDate()).toBe(28);
  expect(taxDeadline("2026-12","zus").getMonth()).toBe(0);
 });
 it("schedules three days ahead and includes the previous accounting period",()=>{
  const reminders=localTaxReminderDates(new Date(2026,11,1),1);
  expect(reminders.find(r=>r.month==="2026-11"&&r.key==="vat")?.date.getDate()).toBe(25);
 });
});

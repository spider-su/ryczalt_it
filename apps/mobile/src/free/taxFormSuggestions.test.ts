import {describe,it,expect} from "vitest";
import {taxFormSuggestions,copyableAmount} from "./taxFormSuggestions";
describe("tax form suggestions",()=>{
 it("copies exact minor units without currency or grouping",()=>{
  expect(copyableAmount("149504")).toBe("1495,04");
  expect(copyableAmount("-1")).toBe("-0,01");
 });
 it("shows only available fields, not fabricated zeros",()=>{
  expect(taxFormSuggestions({missing:["PIT"],zusPayableMinor:"149504"})).toEqual([{title:"ZUS — DRA",rows:[{label:"Łącznie do zapłaty",minor:"149504"}]}]);
 });
});

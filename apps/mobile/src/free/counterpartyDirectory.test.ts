import { describe, expect, it } from "vitest";
import { counterpartyCurrencyTotals, localCounterparties } from "./counterpartyDirectory";
import { projectEffectiveInvoices } from "./effectiveInvoices";
import type { KsefInvoice } from "./invoiceLedger";

const sale: KsefInvoice = {
  ksefId: "A",
  taxpayerNip: "1111111111",
  direction: "issued",
  kind: "standard",
  issueDate: "2026-01-02",
  currency: "PLN",
  grossMinor: "12300",
  netMinor: "10000",
  vatMinor: "2300",
  classification: "unclassified",
  source: "ksef",
  buyerNip: "2222222222",
  buyerName: "Firma Demo",
};

describe("local counterparty directory", () => {
  it("groups a customer's historical sales by NIP and keeps suppliers and corrections separate", () => {
    const { invoices } = projectEffectiveInvoices([
      sale,
      {
        ...sale,
        ksefId: "B",
        issueDate: "2026-04-01",
        buyerName: "Nowa nazwa",
      },
      {
        ...sale,
        ksefId: "C",
        kind: "correction",
        correctionOf: "A",
        correctionAmountMode: "delta",
        issueDate: "2026-02-03",
        netMinor: "-1000",
        vatMinor: "-230",
        grossMinor: "-1230",
      },
      {
        ...sale,
        ksefId: "D",
        direction: "received",
        buyerName: undefined,
        buyerNip: undefined,
        sellerName: "Dostawca",
        sellerNip: "2222222222",
      },
    ]);
    const clients = localCounterparties(invoices, "issued");
    expect(clients).toHaveLength(1);
    expect(clients[0]?.name).toBe("Nowa nazwa");
    expect(clients[0]?.invoices.map(({ ksefId }) => ksefId)).toEqual([
      "B",
      "A",
    ]);
    expect(clients[0]?.invoices[1]).toMatchObject({
      ksefId: "A",
      lastDocumentKsefId: "C",
      correctionCount: 1,
      netMinor: "9000",
      vatMinor: "2070",
      grossMinor: "11070",
    });
    expect(localCounterparties(invoices, "received")).toMatchObject([
      { name: "Dostawca" },
    ]);
  });

  it("sums gross and net across all stored 2026 periods without double counting corrections", () => {
    const projected = projectEffectiveInvoices([
      sale,
      { ...sale, ksefId: "B", issueDate: "2026-04-01", grossMinor: "30000", netMinor: "25000", vatMinor: "5000" },
      { ...sale, ksefId: "C", kind: "correction", correctionOf: "A", correctionAmountMode: "delta",
        issueDate: "2026-02-01", grossMinor: "-1230", netMinor: "-1000", vatMinor: "-230" },
    ]).invoices;
    const totals = counterpartyCurrencyTotals(localCounterparties(projected, "issued")[0]!.invoices);
    expect(totals).toEqual([{ currency: "PLN", invoiceCount: 2, grossMinor: "41070", netMinor: "34000", averageGrossMinor: "20535" }]);
  });

  it("rounds the average invoice to the nearest grosz without floating-point drift", () => {
    const invoices = projectEffectiveInvoices([
      { ...sale, ksefId: "X", grossMinor: "100", netMinor: "100", vatMinor: "0" },
      { ...sale, ksefId: "Y", grossMinor: "101", netMinor: "101", vatMinor: "0" },
    ]).invoices;
    expect(counterpartyCurrencyTotals(invoices)[0]).toMatchObject({
      invoiceCount: 2, grossMinor: "201", averageGrossMinor: "101",
    });
  });

  it("keeps currencies separate and excludes earlier history", () => {
    const invoices = projectEffectiveInvoices([
      sale,
      { ...sale, ksefId: "EUR", currency: "EUR", grossMinor: "4000", netMinor: "3000", vatMinor: "1000" },
      { ...sale, ksefId: "OLD", issueDate: "2025-12-31" },
    ]).invoices;
    expect(counterpartyCurrencyTotals(invoices)).toEqual([
      { currency: "PLN", invoiceCount: 1, grossMinor: "12300", netMinor: "10000", averageGrossMinor: "12300" },
      { currency: "EUR", invoiceCount: 1, grossMinor: "4000", netMinor: "3000", averageGrossMinor: "4000" },
    ]);
  });

  it("does not merge namesakes without NIP or invent parties for anonymous sales", () => {
    const item = { ...sale, buyerNip: undefined };
    expect(
      localCounterparties(
        projectEffectiveInvoices([
          item,
          { ...item, ksefId: "B" },
          { ...item, ksefId: "C", buyerName: undefined },
        ]).invoices,
        "issued",
      ),
    ).toHaveLength(2);
  });
});

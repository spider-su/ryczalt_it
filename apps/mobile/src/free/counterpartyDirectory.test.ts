import { describe, expect, it } from "vitest";
import { localCounterparties } from "./counterpartyDirectory";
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

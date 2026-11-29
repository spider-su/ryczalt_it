import { companyRevision, serializeCompanyWrite } from "./companyWrites";
import { KsefAuthClient } from "./ksefAuth";
import { KsefAndroidEncryptor } from "./ksefNativeEncryption";
import { getKsefTokenForAuthentication } from "./ksefCredentials";
import { KsefInvoiceReader } from "./ksefInvoiceReader";
import { parseMinimalFa3 } from "./parseMinimalFa3";
import { loadCorrectionLinks, saveCorrectionLink } from "./correctionLinks";
import {
  readInvoiceLedger,
  persistInvoiceLedger,
  invalidateInvoiceMonth,
} from "./jsonInvoiceLedger";
import {
  mergeKsefInvoices,
  needsBuyerIdentity,
  type InvoiceLedger,
  type InvoiceDirection,
} from "./invoiceLedger";
import { loadCompany } from "./localCompany";

const activeCompanies = new Set<string>();

/** Explicitly bounded checkpoint-based sync. Never mark a partial import successful. */
export async function synchronizeKsefMonth(
  nip: string,
  month: string,
): Promise<InvoiceLedger> {
  if (!/^\d{10}$/.test(nip) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < "2026-01")
    throw new Error("Invalid taxpayer or month");
  if (activeCompanies.has(nip))
    throw new Error("Synchronization already in progress");
  activeCompanies.add(nip);
  const revision = companyRevision();
  const whileActive = <T>(action: () => Promise<T>) =>
    serializeCompanyWrite(async () => {
      if (companyRevision() !== revision || (await loadCompany())?.nip !== nip)
        throw new Error("Active company changed during synchronization");
      return action();
    });
  try {
    const credential = await getKsefTokenForAuthentication(nip);
    if (!credential) throw new Error("KSeF token is not configured");
    const auth = await new KsefAuthClient(
      "production",
      new KsefAndroidEncryptor(),
    ).authenticate(nip, credential);
    const reader = new KsefInvoiceReader();
    const year = Number(month.slice(0, 4));
    const monthNumber = Number(month.slice(5, 7));
    const nextMonth = new Date(Date.UTC(year, monthNumber, 1))
      .toISOString()
      .slice(0, 10);
    const from = month + "-01T00:00:00+00:00";
    const to = nextMonth + "T00:00:00+00:00";
    let ledger = await whileActive(() => readInvoiceLedger(nip));
    const correctionLinks = await whileActive(() => loadCorrectionLinks(nip));
    const failures: string[] = [];
    for (const [subject, direction] of [
      ["Subject1", "issued"],
      ["Subject2", "received"],
    ] as const) {
      let page = 0;
      while (true) {
        if (page >= 100)
          throw new Error("Too many invoice pages; sync not complete");
        const result = await reader
          .list(auth.accessToken, subject, from, to, page, 100)
          .catch((reason: unknown) => {
            throw new Error(
              `Metadane KSeF (${subject}, strona ${page + 1}): ${reason instanceof Error ? reason.message : "błąd"}`,
              { cause: reason },
            );
          });
        const newInvoices: InvoiceLedger["invoices"] = [];
        for (const ref of result.invoices) {
          const existing = ledger.invoices.find(
            (item) => item.ksefId === ref.ksefNumber && item.direction === direction,
          );
          if (existing) {
            const needsCorrectionLink = existing.kind === "correction" && !existing.correctionOf &&
              !correctionLinks[existing.ksefId];
            const needsSupplier = existing.direction === "received" && !existing.sellerNip;
            if (needsBuyerIdentity(existing)) {
              // Older versions saved the financial values without buyer metadata.
              // An unavailable source document must not invalidate those values or block new imports.
              const recovered = await reader.downloadXml(auth.accessToken, ref.ksefNumber)
                .then(xml => parseMinimalFa3(xml, ref.ksefNumber, nip, direction))
                .catch(() => null);
              if (recovered?.buyerIdentityChecked &&
                  recovered.kind === existing.kind && recovered.issueDate === existing.issueDate &&
                  recovered.currency === existing.currency && recovered.netMinor === existing.netMinor &&
                  recovered.vatMinor === existing.vatMinor && recovered.grossMinor === existing.grossMinor &&
                  recovered.vatPlnMinor === existing.vatPlnMinor) {
                const enriched = { ...existing, buyerIdentityChecked: recovered.buyerIdentityChecked,
                  buyerNip: recovered.buyerNip, buyerName: recovered.buyerName };
                const updated = mergeKsefInvoices(ledger, [enriched]);
                await whileActive(() => persistInvoiceLedger({ taxpayerNip: nip, invoices: [enriched] }));
                ledger = updated;
              }
            }
            if (needsCorrectionLink || needsSupplier) {
              // Re-read authoritative KSeF XML, but never silently overwrite
              // original financial values or correction identities.
              const xml = await reader.downloadXml(auth.accessToken, ref.ksefNumber);
              const recovered = parseMinimalFa3(xml, ref.ksefNumber, nip, direction);
              if (recovered.kind !== existing.kind || recovered.issueDate !== existing.issueDate ||
                  recovered.currency !== existing.currency || recovered.netMinor !== existing.netMinor ||
                  recovered.vatMinor !== existing.vatMinor || recovered.grossMinor !== existing.grossMinor ||
                  recovered.vatPlnMinor !== existing.vatPlnMinor) {
                throw new Error("KSeF metadata does not match stored immutable invoice");
              }
              if (needsCorrectionLink && recovered.correctionOf &&
                  recovered.correctionAmountMode === "delta") {
                await whileActive(() => saveCorrectionLink(nip, existing.ksefId, recovered.correctionOf!));
                correctionLinks[existing.ksefId] = recovered.correctionOf;
              }
              if (needsSupplier && recovered.sellerNip) {
                const enriched = {
                  ...existing,
                  sellerNip: recovered.sellerNip,
                  sellerName: recovered.sellerName,
                  serviceDescription: recovered.serviceDescription,
                  saleDate: recovered.saleDate,
                };
                await whileActive(() => persistInvoiceLedger({ taxpayerNip: nip, invoices: [enriched] }));
                ledger = mergeKsefInvoices(ledger, [enriched]);
              }
            }
            continue;
          }
          if (ledger.synchronizedMonths?.[month]) {
            await whileActive(() => invalidateInvoiceMonth(nip, month));
            const synchronizedMonths = { ...ledger.synchronizedMonths };
            delete synchronizedMonths[month];
            ledger = { ...ledger, synchronizedMonths };
          }
          const xml = await reader
            .downloadXml(auth.accessToken, ref.ksefNumber)
            .catch((reason: unknown) => {
              failures.push(
                `Pobieranie XML: ${reason instanceof Error ? reason.message : "błąd"}`,
              );
              return null;
            });
          if (xml === null) continue;
          try {
            const invoice = parseMinimalFa3(xml, ref.ksefNumber, nip, direction as InvoiceDirection);
            newInvoices.push(ref.invoiceNumber ? { ...invoice, invoiceNumber: ref.invoiceNumber } : invoice);
          } catch (reason) {
            failures.push(
              `Parsowanie XML: ${reason instanceof Error ? reason.message : "błąd"}`,
            );
          }
        }
        ledger = mergeKsefInvoices(ledger, newInvoices);
        if (newInvoices.length)
          await whileActive(() =>
            persistInvoiceLedger({ taxpayerNip: nip, invoices: newInvoices }),
          );
        if (!result.hasMore) break;
        page += 1;
      }
    }
    if (failures.length)
      throw new Error(
        `Nie pobrano ${failures.length} faktur. ${failures.slice(0, 3).join(" | ")}`,
      );
    const completedAt = new Date().toISOString();
    ledger = {
      ...ledger,
      lastSuccessfulSync: completedAt,
      synchronizedMonths: {
        ...ledger.synchronizedMonths,
        [month]: completedAt,
      },
    };
    await whileActive(() =>
      persistInvoiceLedger({
        taxpayerNip: nip,
        invoices: [],
        synchronizedMonths: { [month]: completedAt },
      }),
    );
    return ledger;
  } finally {
    activeCompanies.delete(nip);
  }
}

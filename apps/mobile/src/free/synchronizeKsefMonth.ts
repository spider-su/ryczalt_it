import { companyRevision, serializeCompanyWrite } from "./companyWrites";
import { assertKsefAvailable, rethrowKsefRateLimit } from "./ksefRateLimit";
import { KsefAuthClient } from "./ksefAuth";
import { KsefAndroidEncryptor } from "./ksefNativeEncryption";
import { getKsefTokenForAuthentication } from "./ksefCredentials";
import { paceDurableKsef } from "./durableKsefPacing";
import { KsefInvoiceReader } from "./ksefInvoiceReader";
import { parseMinimalFa3 } from "./parseMinimalFa3";
import { parseIncompleteKsefInvoice, saveIncompleteKsefInvoice, removeIncompleteKsefInvoice } from "./incompleteKsefInvoices";
import { loadCorrectionLinks } from "./correctionLinks";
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
  session?: { accessToken?: string; paced?: boolean },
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
    assertKsefAvailable();
    let accessToken = session?.accessToken;
    if (!accessToken) {
      const credential = await getKsefTokenForAuthentication(nip);
      if (!credential) throw new Error("KSeF token is not configured");
      const auth = await new KsefAuthClient("production", new KsefAndroidEncryptor()).authenticate(nip, credential);
      accessToken = auth.accessToken;
      if (session) session.accessToken = accessToken;
    }
    const auth = { accessToken };
    const reader = new KsefInvoiceReader(fetch, false, () => whileActive(async () => {}), session?.paced ? kind => paceDurableKsef(nip,kind) : undefined);
    const year = Number(month.slice(0, 4));
    const monthNumber = Number(month.slice(5, 7));
    const nextMonth = new Date(Date.UTC(year, monthNumber, 1))
      .toISOString()
      .slice(0, 10);
    const from = month + "-01T00:00:00+00:00";
    const to = nextMonth + "T00:00:00+00:00";
    let ledger = await whileActive(() => readInvoiceLedger(nip));
    if (ledger.synchronizedMonths?.[month]) {
      await whileActive(() => invalidateInvoiceMonth(nip, month));
      const synchronizedMonths = { ...ledger.synchronizedMonths };
      delete synchronizedMonths[month];
      ledger = { ...ledger, synchronizedMonths };
    }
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
            const needsCorrectionMetadata = existing.kind === "correction" &&
              (!existing.correctionMetadataChecked || !existing.correctionOf || !existing.correctionAmountMode);
            const needsSupplier = existing.direction === "received" && !existing.sellerNip;
            if (needsBuyerIdentity(existing)) {
              // Older versions saved the financial values without buyer metadata.
              // An unavailable source document must not invalidate those values or block new imports.
              const recovered = await reader.downloadXml(auth.accessToken, ref.ksefNumber)
                .then(xml => parseMinimalFa3(xml, ref.ksefNumber, nip, direction))
                .catch((reason: unknown) => { rethrowKsefRateLimit(reason); return null; });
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
            if (needsCorrectionMetadata || needsSupplier) {
              // Re-read authoritative KSeF XML, but never silently overwrite
              // original financial values or correction identities.
              let recovered: InvoiceLedger["invoices"][number];
              try {
                recovered = parseMinimalFa3(await reader.downloadXml(auth.accessToken, ref.ksefNumber), ref.ksefNumber, nip, direction);
              } catch (reason) {
                rethrowKsefRateLimit(reason);
                failures.push(`${ref.ksefNumber}: ${reason instanceof Error ? reason.message : "Nie można odzyskać danych KSeF"}`);
                continue;
              }
              if (recovered.kind !== existing.kind || recovered.issueDate !== existing.issueDate ||
                  recovered.currency !== existing.currency || recovered.netMinor !== existing.netMinor ||
                  recovered.vatMinor !== existing.vatMinor || recovered.grossMinor !== existing.grossMinor ||
                  recovered.vatPlnMinor !== existing.vatPlnMinor) {
                failures.push(`${ref.ksefNumber}: dane KSeF nie odpowiadają zapisanej fakturze`);
                continue;
              }
              if (needsCorrectionMetadata && recovered.correctionOf &&
                  recovered.correctionAmountMode === "delta") {
                if (correctionLinks[existing.ksefId] && correctionLinks[existing.ksefId] !== recovered.correctionOf)
                  throw new Error(`${ref.ksefNumber}: sprzeczne powiązanie korekty KSeF`);
                const enriched = {
                  ...existing,
                  correctionOf: recovered.correctionOf,
                  correctionAmountMode: recovered.correctionAmountMode,
                  correctionTiming: recovered.correctionTiming,
                  correctedIssueDate: recovered.correctedIssueDate,
                  correctedInvoiceNumber: recovered.correctedInvoiceNumber,
                  correctedSaleDate: recovered.correctedSaleDate,
                  correctionMetadataChecked: true as const,
                };
                const updated = mergeKsefInvoices(ledger, [enriched]);
                await whileActive(() => persistInvoiceLedger({ taxpayerNip: nip, invoices: [enriched] }));
                ledger = updated;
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
            await whileActive(() => removeIncompleteKsefInvoice(nip, month, ref.ksefNumber));
            continue;
          }
          const xml = await reader
            .downloadXml(auth.accessToken, ref.ksefNumber)
            .catch((reason: unknown) => {
              rethrowKsefRateLimit(reason);
              const message = `Pobieranie XML: ${reason instanceof Error ? reason.message : "błąd"}`;
              failures.push(`${ref.ksefNumber}: ${message}`);
              return null;
            });
          if (xml === null) {
            // KSeF metadata still identifies exactly which document failed.
            await whileActive(() => saveIncompleteKsefInvoice(nip, month, {
              ksefId: ref.ksefNumber,
              direction,
              ...(ref.invoiceNumber ? { invoiceNumber: ref.invoiceNumber } : {}),
              reason: "Nie udało się pobrać XML z KSeF",
            }));
            continue;
          }
          try {
            const invoice = parseMinimalFa3(xml, ref.ksefNumber, nip, direction as InvoiceDirection);
            if (invoice.issueDate >= "2026-01-01") {
              const saved = ref.invoiceNumber ? { ...invoice, invoiceNumber: ref.invoiceNumber } : invoice;
              const updated = mergeKsefInvoices(ledger, [saved]);
              await whileActive(() => persistInvoiceLedger({ taxpayerNip: nip, invoices: [saved] }));
              ledger = updated;
              newInvoices.push(saved);
            }
          } catch (reason) {
            const message = reason instanceof Error ? reason.message : "błąd";
            // A partial document is diagnostic only, never an accounting input.
            let preview: ReturnType<typeof parseIncompleteKsefInvoice>;
            try {
              preview = parseIncompleteKsefInvoice(xml, ref.ksefNumber, nip, direction, message);
            } catch {
              // Never extract fields from a malformed or mismatched source.
              // The authenticated KSeF listing still supplies an official ID.
              preview = {
                ksefId: ref.ksefNumber,
                direction,
                ...(ref.invoiceNumber ? { invoiceNumber: ref.invoiceNumber } : {}),
                reason: message,
              };
            }
            await whileActive(() => saveIncompleteKsefInvoice(nip, month, preview));
            failures.push(`${ref.ksefNumber}: Parsowanie XML: ${message}`);
          }
        }
        for (const invoice of newInvoices)
          await whileActive(() => removeIncompleteKsefInvoice(nip, month, invoice.ksefId));
        if (!result.hasMore) break;
        page += 1;
      }
    }
    // Fetch missing parents by official identifier. This also covers incomplete
    // chains in already-synced months without treating a direct fetch as coverage.
    const known = new Set(ledger.invoices.map(invoice => invoice.ksefId));
    const attempted = new Set<string>();
    const pending = ledger.invoices.filter(invoice => invoice.kind === "correction" && invoice.issueDate.startsWith(month));
    for (const correction of pending) {
      const parentId = correction.correctionOf ?? correctionLinks[correction.ksefId];
      if (!parentId || known.has(parentId) || attempted.has(parentId)) continue;
      if (attempted.size >= 100) {
        failures.push("Osiągnięto limit odzyskiwania faktur pierwotnych; ponów synchronizację.");
        break;
      }
      attempted.add(parentId);
      try {
        const parent = parseMinimalFa3(await reader.downloadXml(auth.accessToken, parentId), parentId, nip, correction.direction);
        if (parent.issueDate < "2026-01-01" || parent.issueDate > correction.issueDate ||
            parent.currency !== correction.currency || (correction.correctedIssueDate && parent.issueDate !== correction.correctedIssueDate))
          throw new Error("Faktura pierwotna jest poza zakresem lub ma niezgodne dane");
        const updated = mergeKsefInvoices(ledger, [parent]);
        await whileActive(() => persistInvoiceLedger({ taxpayerNip: nip, invoices: [parent] }));
        ledger = updated;
        known.add(parent.ksefId);
        if (parent.kind === "correction") pending.push(parent);
      } catch (reason) {
        rethrowKsefRateLimit(reason);
        failures.push(`${correction.ksefId}: brak faktury pierwotnej ${parentId} (${reason instanceof Error ? reason.message : "błąd KSeF"})`);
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

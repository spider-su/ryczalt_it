/**
 * Read-only KSeF v2 transport. No document body or JWT is persisted here.
 * A caller must supply a freshly authenticated access token.
 */
import { assertKsefAvailable, registerKsefRateLimit } from "./ksefRateLimit";
import { paceKsefRequest } from "./ksefRequestPacer";
export interface KsefInvoiceReference {
  ksefNumber: string;
  invoiceNumber: string;
  invoicingDate: string;
}
export type KsefQuerySubject = "Subject1" | "Subject2";
const API = "https://api.ksef.mf.gov.pl";
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Invalid KSeF response");
  return value as Record<string, unknown>;
}
function nonEmpty(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing KSeF invoice identifier");
  return value;
}
export class KsefInvoiceReader {
  constructor(private readonly transport: typeof fetch = fetch, private readonly paced = false, private readonly beforeRequest?: () => Promise<void>, private readonly pace?: (kind: "xml" | "metadata") => Promise<void>) {}
  private async request(path: string, token: string, body?: unknown): Promise<Response> {
    if (!token) throw new Error("KSeF authentication required");
    for (let attempt = 0; attempt < 3; attempt++) {
      assertKsefAvailable();
      if (this.pace) await this.pace(body === undefined ? "xml" : "metadata");
      else if (this.paced) await paceKsefRequest(body === undefined ? "xml" : "metadata");
      await this.beforeRequest?.();
      assertKsefAvailable();
      let response: Response;
      try {
        response = await this.transport(API + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: body === undefined ? "application/xml, application/json" : "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      } catch (reason) {
        if (attempt === 2) throw new Error(`KSeF network failure (${path.startsWith("/v2/invoices/ksef/") ? "invoice download" : "metadata query"})`, { cause: reason });
        await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
        continue;
      }
      if (response.ok) return response;
      if (response.status === 429) throw registerKsefRateLimit(response.headers.get("Retry-After"));
      // Retry temporary API outages; never retry a rate-limited request blindly.
      if (response.status >= 500 && attempt < 2) {
        const header = response.headers.get("Retry-After");
        const retryAfterMs = header && /^\d+$/.test(header) ? Number(header) * 1000
          : header ? Date.parse(header) - Date.now() : NaN;
        if (retryAfterMs > 15_000) throw new Error("KSeF temporarily unavailable; retry later");
        await new Promise(resolve => setTimeout(resolve, retryAfterMs >= 0 ? retryAfterMs : 400 * (attempt + 1)));
        continue;
      }
      throw new Error(`KSeF request failed (HTTP ${response.status})`);
    }
    throw new Error("KSeF retries exhausted");
  }
  async list(
    token: string, subjectType: KsefQuerySubject, from: string, to: string,
    pageOffset = 0, pageSize = 100,
  ): Promise<{ invoices: KsefInvoiceReference[]; hasMore: boolean }> {
    if (!/^\d{4}-\d{2}-\d{2}T/.test(from) || !/^\d{4}-\d{2}-\d{2}T/.test(to))
      throw new Error("Invalid KSeF date interval");
    if (!Number.isInteger(pageOffset) || pageOffset < 0 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 250)
      throw new Error("Invalid KSeF pagination");
    const response = await this.request(
      `/v2/invoices/query/metadata?pageOffset=${pageOffset}&pageSize=${pageSize}`,
      token,
      { subjectType, dateRange: { dateType: "Issue", from, to } },
    );
    const payload = record(await response.json());
    if (!Array.isArray(payload.invoices) || typeof payload.hasMore !== "boolean" || typeof payload.isTruncated !== "boolean")
      throw new Error("Unexpected KSeF metadata response");
    if (payload.isTruncated) throw new Error("KSeF results are truncated; sync is incomplete");
    if (payload.hasMore && payload.invoices.length === 0) throw new Error("Empty KSeF page with more results");
    const invoices = payload.invoices.map((item) => {
      const value = record(item);
      return {
        ksefNumber: nonEmpty(value.ksefNumber),
        invoiceNumber: nonEmpty(value.invoiceNumber),
        invoicingDate: nonEmpty(value.invoicingDate),
      };
    });
    return { invoices, hasMore: payload.hasMore };
  }
  async downloadXml(token: string, ksefNumber: string): Promise<string> {
    if (!/^[A-Za-z0-9-]{10,120}$/.test(ksefNumber)) throw new Error("Invalid KSeF number");
    const response = await this.request(`/v2/invoices/ksef/${encodeURIComponent(ksefNumber)}`, token);
    const xml = await response.text();
    if (xml.length > 2_000_000 || !xml.includes("<")) throw new Error("Invalid KSeF XML");
    return xml; // transient only; caller must extract minimum fields, never persist XML
  }
}

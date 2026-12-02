import { describe, expect, it, vi } from "vitest";
import { KsefInvoiceReader } from "./ksefInvoiceReader";
import { KsefRateLimitError, findKsefRateLimit } from "./ksefRateLimit";
describe("shared KSeF cooldown", () => {
  it("honors a long Retry-After across reader instances and resumes after expiry", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-02T09:00:00Z"));
      const transport = vi.fn().mockResolvedValueOnce(new Response("", {status:429, headers:{"Retry-After":"3600"}}))
        .mockResolvedValueOnce(new Response("<xml/>"));
      const first = new KsefInvoiceReader(transport as typeof fetch);
      const second = new KsefInvoiceReader(transport as typeof fetch);
      const id = "1234567890-20260101-AAA";
      await expect(first.downloadXml("token", id)).rejects.toMatchObject({retryAt: Date.now()+3600000});
      await expect(second.downloadXml("token", id)).rejects.toBeInstanceOf(KsefRateLimitError);
      expect(transport).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(3600000);
      await expect(second.downloadXml("token", id)).resolves.toBe("<xml/>");
      expect(transport).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
  it("recognizes wrapped rate-limit errors", () => {
    const error = new KsefRateLimitError(Date.now()+30000);
    expect(findKsefRateLimit(new Error("metadata", {cause:error}))).toBe(error);
  });
});

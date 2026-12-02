import { describe, expect, it, vi } from "vitest";
import { KSEF_REQUEST_INTERVAL_MS, paceKsefRequest } from "./ksefRequestPacer";
describe("historical KSeF pacing", () => {
  it("spaces XML and metadata independently across requests", async () => {
    let now = 1_000_000;
    const sleep = vi.fn(async (ms: number) => { now += ms; });
    await paceKsefRequest("xml", () => now, sleep);
    await paceKsefRequest("metadata", () => now, sleep);
    expect(sleep).not.toHaveBeenCalled();
    await paceKsefRequest("xml", () => now, sleep);
    expect(sleep).toHaveBeenLastCalledWith(KSEF_REQUEST_INTERVAL_MS.xml);
    await paceKsefRequest("metadata", () => now, sleep);
    expect(sleep).toHaveBeenLastCalledWith(KSEF_REQUEST_INTERVAL_MS.metadata - KSEF_REQUEST_INTERVAL_MS.xml);
  });
});

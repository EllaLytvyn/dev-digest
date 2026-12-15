import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useResyncIndex } from "./useResyncIndex";
import { RESYNC_WAIT_MS } from "./constants";

let stamp = "t0";
let resyncBody: object = { status: "queued" };
const fetchMock = vi.fn();

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, "invalidateQueries");
  const W = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { W, spy };
}

beforeEach(() => {
  vi.useFakeTimers();
  stamp = "t0";
  resyncBody = { status: "queued" };
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const body = init?.method === "POST" ? resyncBody : { status: "partial", lastIndexedSha: "s", updatedAt: stamp };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

async function started() {
  const { W, spy } = wrapper();
  const hook = renderHook(() => useResyncIndex("r1", "pr1"), { wrapper: W });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  await act(async () => {
    await hook.result.current.start();
  });
  return { hook, spy };
}

describe("useResyncIndex", () => {
  it("finishes and refetches the blast radius once updatedAt moves", async () => {
    const { hook, spy } = await started();
    expect(hook.result.current.phase).toBe("running");
    stamp = "t1";
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(hook.result.current.phase).toBe("done");
    expect(spy).toHaveBeenCalledWith({ queryKey: ["blast", "pr1"] });
    const calls = fetchMock.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("times out when nothing changes and stops polling", async () => {
    const { hook, spy } = await started();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESYNC_WAIT_MS + 10);
    });
    expect(hook.result.current.phase).toBe("timeout");
    expect(spy).not.toHaveBeenCalledWith({ queryKey: ["blast", "pr1"] });
    const calls = fetchMock.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("reports notStarted when the server answers degraded", async () => {
    resyncBody = { status: "skipped", degraded: true };
    const { hook } = await started();
    expect(hook.result.current.phase).toBe("notStarted");
  });

  it("sends one POST for a double click", async () => {
    const { W } = wrapper();
    const hook = renderHook(() => useResyncIndex("r1", "pr1"), { wrapper: W });
    await act(async () => {
      await Promise.all([hook.result.current.start(), hook.result.current.start()]);
    });
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("goes back to idle when the POST fails", async () => {
    const ok = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "POST" ? new Response("{}", { status: 500 }) : ok(url, init),
    );
    const { hook } = await started();
    expect(hook.result.current.phase).toBe("idle");
  });

  it("does not start without a known index state", async () => {
    fetchMock.mockImplementation(async () => new Response("{}", { status: 500 }));
    const { hook } = await started();
    expect(hook.result.current.phase).toBe("notStarted");
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });
});

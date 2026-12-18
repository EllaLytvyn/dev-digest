import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, waitFor, cleanup } from "@testing-library/react";
import { useQuery } from "@tanstack/react-query";
import { Providers } from "./providers";
import { ApiError } from "./api";

const h = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("./toast", () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  notify: { error: h.error },
}));
vi.mock("./theme", () => ({ ThemeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("./repo-context", () => ({ RepoProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

function Failing({ quiet, id }: { quiet: boolean; id: string }) {
  useQuery({
    queryKey: ["x", id],
    queryFn: () => Promise.reject(new ApiError("boom", 500)),
    retry: false,
    meta: quiet ? { quiet: true } : undefined,
  });
  return null;
}

afterEach(() => {
  cleanup();
  h.error.mockClear();
});

describe("Providers query errors", () => {
  it("toasts a 500 unless the query is marked quiet", async () => {
    render(
      <Providers>
        <Failing quiet id="a" />
      </Providers>,
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(h.error).not.toHaveBeenCalled();
    cleanup();
    render(
      <Providers>
        <Failing quiet={false} id="b" />
      </Providers>,
    );
    await waitFor(() => expect(h.error).toHaveBeenCalledWith("boom"));
  });
});

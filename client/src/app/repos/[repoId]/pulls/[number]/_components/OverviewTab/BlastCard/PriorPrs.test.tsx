import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import blast from "../../../../../../../../../messages/en/blast.json";
import { ApiError } from "@/lib/api";
import { PriorPrs } from "./PriorPrs";

const h = vi.hoisted(() => ({ q: {} as object }));
vi.mock("@/lib/hooks/pr-history", () => ({ usePrHistory: () => h.q }));

const view = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ blast }}>
      <PriorPrs prId="p" repoFullName="o/r" />
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe("PriorPrs", () => {
  it("shows the count collapsed, then the list with links", () => {
    h.q = {
      data: {
        history: [
          { pr_number: 7, title: "Fix limiter", merged_at: "2026-01-02T10:00:00Z", author: "ann", files_overlap: ["a.ts", "b.ts"], notes: "" },
        ],
      },
    };
    view();
    const toggle = screen.getByRole("button", { name: /Prior PRs/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("1");
    expect(screen.queryByText("Fix limiter")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByRole("link", { name: "#7" })).toHaveAttribute("href", "https://github.com/o/r/pull/7");
    expect(screen.getByText(/2026-01-02/)).toBeInTheDocument();
    expect(screen.getByText("2 shared files")).toHaveAttribute("title", "a.ts\nb.ts");
  });

  it("shows the empty state", () => {
    h.q = { data: { history: [] } };
    view();
    fireEvent.click(screen.getByRole("button", { name: /Prior PRs/ }));
    expect(screen.getByText(blast.history.empty)).toBeInTheDocument();
  });

  it("shows different quiet messages for config_error and other failures", () => {
    h.q = { isError: true, error: new ApiError("x", 500, "config_error") };
    view();
    expect(screen.getByText(blast.history.configError)).toBeInTheDocument();
    cleanup();
    h.q = { isError: true, error: new ApiError("x", 502, "external_service_error") };
    view();
    expect(screen.getByText(blast.history.unavailable)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

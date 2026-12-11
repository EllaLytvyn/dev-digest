import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadius, PrIntentRecord } from "@devdigest/shared";
import blast from "../../../../../../../../messages/en/blast.json";
import intent from "../../../../../../../../messages/en/intent.json";
import { OverviewTab } from "./OverviewTab";

const h = vi.hoisted(() => ({ intent: {} as object, blast: {} as object, run: vi.fn() }));
vi.mock("@/lib/hooks/intent", () => ({
  useIntent: () => h.intent,
  useRecomputeIntent: () => ({ mutate: h.run, isPending: false }),
}));
vi.mock("@/lib/hooks/blast", () => ({ useBlast: () => h.blast }));

const INTENT: PrIntentRecord = { pr_id: "pr1", intent: "Limit public traffic.", in_scope: ["limiter"], out_of_scope: [] };
const BLAST: BlastRadius = {
  changed_symbols: [
    { name: "rateLimit", file: "src/limit.ts", kind: "function" },
    { name: "Badge", file: "src/badge.tsx", kind: "function" },
  ],
  downstream: [
    {
      symbol: "rateLimit",
      callers: [
        { name: "register", file: "src/app.ts", line: 12 },
        { name: "boot", file: "src/server.ts", line: 3 },
      ],
      endpoints_affected: ["GET /x"],
      crons_affected: [],
    },
    { symbol: "Badge", callers: [], endpoints_affected: [], crons_affected: [] },
  ],
  summary: "",
};

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ intent, blast }}>
      <OverviewTab prId="pr1" prBody="Body text" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.intent = { data: null };
  h.blast = { data: BLAST };
  h.run.mockClear();
});
afterEach(cleanup);

describe("OverviewTab", () => {
  it("PR without an intent: explains the empty state and computes it only on click", () => {
    renderTab();
    expect(screen.getByText("Intent not yet analysed")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(h.run).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Run Intent" }));
    expect(h.run).toHaveBeenCalledTimes(1);
  });

  it("stored intent: shows it with Recompute", () => {
    h.intent = { data: INTENT };
    renderTab();
    expect(screen.getByText("Limit public traffic.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recompute" })).toBeInTheDocument();
    expect(screen.queryByText("Intent not yet analysed")).not.toBeInTheDocument();
  });

  it("blast radius: totals, then callers of an expanded symbol", () => {
    renderTab();
    expect(screen.getByText("2 symbols")).toBeInTheDocument();
    expect(screen.getByText("1 endpoint")).toBeInTheDocument();
    expect(screen.queryByText(/src\/app\.ts:12/)).not.toBeInTheDocument();

    const row = screen.getByRole("button", { name: /rateLimit/ });
    expect(row.textContent).toContain("2 callers");
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/src\/app\.ts:12/)).toBeInTheDocument();
    expect(screen.getByText("Defined in src/limit.ts")).toBeInTheDocument();
  });

  it("repo without an index: shows the server's reason instead of zero counters", () => {
    h.blast = { data: { changed_symbols: [], downstream: [], summary: "This repository is not indexed yet." } };
    renderTab();
    expect(screen.getByText("This repository is not indexed yet.")).toBeInTheDocument();
    expect(screen.queryByText(/symbols/)).not.toBeInTheDocument();
  });

  it("a failed card does not take the other one down", () => {
    h.blast = { isError: true, refetch: vi.fn() };
    renderTab();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the blast radius");
    expect(screen.getByRole("button", { name: "Run Intent" })).toBeInTheDocument();
    expect(screen.getByText("Body text")).toBeInTheDocument();
  });
});

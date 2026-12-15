import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrBlast, PrIntentRecord } from "@devdigest/shared";
import blast from "../../../../../../../../messages/en/blast.json";
import intent from "../../../../../../../../messages/en/intent.json";
import { OverviewTab } from "./OverviewTab";

const h = vi.hoisted(() => ({ intent: {} as object, blast: {} as object, history: {} as object, run: vi.fn() }));
vi.mock("@/lib/hooks/pr-history", () => ({ usePrHistory: () => h.history }));
vi.mock("@/lib/hooks/intent", () => ({
  useIntent: () => h.intent,
  useRecomputeIntent: () => ({ mutate: h.run, isPending: false }),
}));
vi.mock("@/lib/hooks/blast", () => ({ useBlast: () => h.blast }));
vi.mock("@/lib/hooks/repo-intel", () => ({
  useRepoIntelStatus: () => ({ data: undefined, refetch: vi.fn() }),
  useResyncRepoIntel: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));

const INTENT: PrIntentRecord = { pr_id: "pr1", intent: "Limit public traffic.", in_scope: ["limiter"], out_of_scope: [] };
const BLAST: PrBlast = {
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
      callers_total: 2,
      endpoints_affected: ["GET /x"],
      crons_affected: [],
    },
    { symbol: "Badge", callers: [], callers_total: 0, endpoints_affected: [], crons_affected: [] },
  ],
  file_facts: [],
  summary: "",
  degraded: false,
  reason: null,
  indexed_sha: "abc123",
};

/** Counters render the number in <b>, so match on the whole span's text. */
const stat = (text: string) =>
  screen.getByText((_, el) => el?.tagName === "SPAN" && el.firstElementChild?.tagName === "B" && el.textContent === text);

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ intent, blast }}>
      <OverviewTab prId="pr1" repoId="r1" repoFullName="acme/app" prBody="Body text" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.intent = { data: null };
  h.blast = { data: BLAST };
  h.history = { data: { history: [] } };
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

  it("blast radius: totals, callers visible at once, collapse on click", () => {
    renderTab();
    expect(stat("2 symbols")).toBeInTheDocument();
    expect(stat("2 callers")).toBeInTheDocument();
    expect(stat("1 endpoint")).toBeInTheDocument();
    expect(stat("0 crons")).toBeInTheDocument();
    expect(screen.getByText("src/app.ts:12")).toHaveAttribute(
      "href",
      "https://github.com/acme/app/blob/abc123/src/app.ts#L12",
    );
    expect(screen.getByText("GET /x")).toBeInTheDocument();
    expect(screen.getByText("Defined in src/limit.ts")).toBeInTheDocument();

    const row = screen.getByRole("button", { name: /rateLimit\(\)/ });
    expect(row.textContent).toContain("2 callers");
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("src/app.ts:12")).not.toBeInTheDocument();
  });

  it("symbols without callers are folded until clicked; no sha means no link", () => {
    h.blast = { data: { ...BLAST, indexed_sha: null } };
    renderTab();
    expect(screen.getByText("src/app.ts:12").closest("a")).toBeNull();
    expect(screen.queryByText(/Badge/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1 symbol without callers" }));
    expect(screen.getByText(/Badge/)).toBeInTheDocument();
  });

  it("capped callers are labelled", () => {
    const d = BLAST.downstream[0]!;
    h.blast = { data: { ...BLAST, downstream: [{ ...d, callers_total: 25 }] } };
    renderTab();
    expect(screen.getByText("Showing 2 of 25 callers")).toBeInTheDocument();
  });

  it.each([
    ["flag_off", "Blast radius is turned off."],
    ["index_failed", "Indexing this repository failed."],
    ["repo_too_large", "This repository is too large to index."],
    ["no_data", "This repository is not indexed yet."],
  ] as const)("unusable index (%s): reason only, no counters; Resync except flag_off", (reason, text) => {
    h.blast = { data: { ...BLAST, changed_symbols: [], downstream: [], degraded: true, reason } };
    renderTab();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/symbols/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resync" }) !== null).toBe(reason !== "flag_off");
  });

  it("partial index: notice next to counters; empty states differ", () => {
    h.blast = { data: { ...BLAST, degraded: true, reason: "index_partial" } };
    renderTab();
    expect(screen.getByText("Index incomplete")).toBeInTheDocument();
    expect(screen.getByText("The index is incomplete, so some callers may be missing.")).toBeInTheDocument();
    expect(stat("2 symbols")).toBeInTheDocument();
    cleanup();

    const noCallers = BLAST.downstream.map((d) => ({ ...d, callers: [], callers_total: 0 }));
    h.blast = { data: { ...BLAST, downstream: noCallers } };
    renderTab();
    expect(screen.getByText("2 changed symbols, no downstream callers found.")).toBeInTheDocument();
    cleanup();

    h.blast = { data: { ...BLAST, downstream: noCallers, degraded: true, reason: "index_partial" } };
    renderTab();
    expect(screen.getByText(/the index is incomplete, so some may be missing/)).toBeInTheDocument();
    cleanup();

    h.blast = { data: { ...BLAST, changed_symbols: [], downstream: [] } };
    renderTab();
    expect(screen.getByText("This PR changes no indexed symbols.")).toBeInTheDocument();
  });

  it("a failed card does not take the other one down", () => {
    h.blast = { isError: true, refetch: vi.fn() };
    renderTab();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the blast radius");
    expect(screen.getByRole("button", { name: "Run Intent" })).toBeInTheDocument();
    expect(screen.getByText("Body text")).toBeInTheDocument();
  });

  it("a failed history request keeps blast, intent and description", () => {
    h.intent = { data: INTENT };
    h.history = { isError: true, error: new Error("boom") };
    renderTab();
    expect(screen.getByText("Prior PRs are unavailable right now.")).toBeInTheDocument();
    expect(stat("2 symbols")).toBeInTheDocument();
    expect(screen.getByText("Limit public traffic.")).toBeInTheDocument();
    expect(screen.getByText("Body text")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

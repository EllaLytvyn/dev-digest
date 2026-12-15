import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrBlast } from "@devdigest/shared";
import blast from "../../../../../../../../../messages/en/blast.json";
import { blastTotals, callerName, callerUrl, symbolLabel } from "./helpers";
import { BlastCard } from "./BlastCard";

const h = vi.hoisted(() => ({ blast: {} as object, history: { data: { history: [] } } as object }));
vi.mock("@/lib/hooks/pr-history", () => ({ usePrHistory: () => h.history }));
vi.mock("@/lib/hooks/blast", () => ({ useBlast: () => h.blast }));
vi.mock("@/lib/hooks/repo-intel", () => ({
  useRepoIntelStatus: () => ({ data: undefined, refetch: vi.fn() }),
  useResyncRepoIntel: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));

const DATA: PrBlast = {
  changed_symbols: [{ name: "A", file: "src/a.ts", kind: "function" }],
  downstream: [
    {
      symbol: "A",
      callers: [{ name: "x", file: "src/x.ts", line: 1 }],
      callers_total: 1,
      endpoints_affected: ["GET /a"],
      crons_affected: ["0 * * * *"],
    },
  ],
  file_facts: [],
  summary: "",
  degraded: false,
  reason: null,
  indexed_sha: "sha1",
};

/** Counters render the number in <b>, so match on the whole span's text. */
const stat = (text: string) =>
  screen.getByText((_, el) => el?.tagName === "SPAN" && el.firstElementChild?.tagName === "B" && el.textContent === text);

afterEach(cleanup);

describe("BlastCard", () => {
  it("shows endpoint and cron chips under their symbol, with counts", () => {
    h.blast = { data: DATA };
    render(
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <BlastCard prId="p" repoId="r" repoFullName="o/r" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("GET /a")).toBeInTheDocument();
    expect(screen.getByText("0 * * * *")).toBeInTheDocument();
    expect(stat("1 cron")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /A\(\)/ }));
    expect(screen.queryByText("GET /a")).not.toBeInTheDocument();
  });
});

describe("BlastCard graph toggle", () => {
  const view = () =>
    render(
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <BlastCard prId="p" repoId="r" repoFullName="o/r" />
      </NextIntlClientProvider>,
    );

  it("switches between tree and graph", () => {
    h.blast = { data: DATA };
    view();
    const graphBtn = screen.getByRole("button", { name: "Graph" });
    expect(graphBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Tree" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(graphBtn);
    expect(screen.getByRole("img", { name: /Blast radius graph/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /A\(\)/ })).not.toBeInTheDocument();
    expect(graphBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Tree" }));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /A\(\)/ })).toBeInTheDocument();
  });

  it("has no toggle without callers and notes trimmed graphs", () => {
    h.blast = { data: { ...DATA, downstream: [{ ...DATA.downstream[0]!, callers: [], callers_total: 0 }] } };
    view();
    expect(screen.queryByRole("button", { name: "Graph" })).not.toBeInTheDocument();
    cleanup();
    const many = Array.from({ length: 12 }, (_, i) => ({ ...DATA.downstream[0]!, symbol: `S${i}` }));
    h.blast = { data: { ...DATA, downstream: many } };
    view();
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(screen.getByText(/Showing 10 of 12 symbols/)).toBeInTheDocument();
  });
});

describe("chips", () => {
  it("belong to their own symbol: collapsing one keeps the other's", () => {
    const b = { ...DATA.downstream[0]!, symbol: "B", endpoints_affected: ["GET /b"], crons_affected: [] };
    h.blast = { data: { ...DATA, downstream: [DATA.downstream[0]!, b] } };
    render(
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <BlastCard prId="p" repoId="r" repoFullName="o/r" />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /A\(\)/ }));
    expect(screen.queryByText("GET /a")).not.toBeInTheDocument();
    expect(screen.getByText("GET /b")).toBeInTheDocument();
  });
});

describe("helpers", () => {
  it("totals, labels and links", () => {
    expect(blastTotals(DATA)).toEqual({ symbols: 1, callers: 1, endpoints: 1, crons: 1 });
    expect(symbolLabel("A", "function")).toBe("A()");
    expect(symbolLabel("A", "class")).toBe("A");
    expect(callerName("x.test.ts", "src/x.test.ts")).toBeNull();
    expect(callerName("Card", "src/Card.jsx")).toBeNull();
    expect(callerName("main", "src/x.ts")).toBe("main");
    expect(callerUrl("o/r", null, "a.ts", 1)).toBeNull();
    expect(callerUrl(null, "s", "a.ts", 1)).toBeNull();
  });
});

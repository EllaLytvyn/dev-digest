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

describe("BlastCard graph window", () => {
  const view = () =>
    render(
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <BlastCard prId="p" repoId="r" repoFullName="o/r" />
      </NextIntlClientProvider>,
    );
  const two: PrBlast = {
    ...DATA,
    changed_symbols: [
      { name: "A", file: "src/a.ts", kind: "function" },
      { name: "B", file: "src/b.ts", kind: "function" },
    ],
    downstream: [
      { ...DATA.downstream[0]!, callers: [{ name: "x", file: "src/x.ts", line: 1 }] },
      { ...DATA.downstream[0]!, symbol: "B", callers: [{ name: "y", file: "src/y.ts", line: 7 }] },
    ],
    file_facts: [
      { file: "src/x.ts", endpoints: ["GET /x"], crons: [] },
      { file: "src/y.ts", endpoints: [], crons: ["0 3 * * *"] },
    ],
  };
  const node = (name: RegExp) => screen.getByLabelText(name);

  it("keeps the tree in the card and opens the graph in a window that Escape closes", () => {
    h.blast = { data: DATA };
    view();
    const open = screen.getByRole("button", { name: "Graph" });
    expect(open).toHaveAttribute("aria-haspopup", "dialog");
    open.focus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(open);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Blast radius graph");
    expect(screen.getByRole("group", { name: /Blast radius graph: 1 symbols/ })).toBeInTheDocument();
    // The tree stays behind the window.
    expect(screen.getByRole("button", { name: /A\(\)/ })).toBeInTheDocument();
    // Focus moves into the window, onto the graph itself; no node is traced yet.
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(document.querySelectorAll("[data-dim]")).toHaveLength(0);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(open).toHaveFocus();
  });

  it("closes with the x button", () => {
    h.blast = { data: DATA };
    view();
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("hovering a symbol dims the other symbol's path; leaving restores everything", () => {
    h.blast = { data: two };
    view();
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(screen.getByText("1 ENDPOINT")).toBeInTheDocument();
    fireEvent.mouseEnter(node(/^A\(\) \(function\)/));
    expect(node(/^x — src\/x.ts:1/)).not.toHaveAttribute("data-dim");
    expect(node(/^GET \/x/)).not.toHaveAttribute("data-dim");
    expect(node(/^B\(\)/)).toHaveAttribute("data-dim", "true");
    expect(node(/^y — /)).toHaveAttribute("data-dim", "true");
    expect(node(/^0 3/)).toHaveAttribute("data-dim", "true");
    fireEvent.mouseLeave(screen.getByRole("group", { name: /Blast radius graph/ }));
    expect(document.querySelectorAll("[data-dim]")).toHaveLength(0);
  });

  it("keyboard focus traces the same way, from the cron back to its symbol", () => {
    h.blast = { data: two };
    view();
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    fireEvent.focus(node(/^0 3/));
    expect(node(/^B\(\)/)).not.toHaveAttribute("data-dim");
    expect(node(/^A\(\)/)).toHaveAttribute("data-dim", "true");
  });

  it("has no graph button without callers and notes trimmed graphs", () => {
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

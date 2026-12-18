import { describe, it, expect } from "vitest";
import type { PrBlast } from "@devdigest/shared";
import { layoutBlastGraph, traceNode } from "./graph-layout";

function blast(over: Partial<PrBlast> = {}): PrBlast {
  return {
    changed_symbols: [],
    downstream: [
      {
        symbol: "A",
        callers: [{ name: "shared", file: "src/s.ts", line: 1 }, { name: "own", file: "src/o.ts", line: 2 }],
        callers_total: 2,
        endpoints_affected: ["GET /s"],
        crons_affected: [],
      },
      {
        symbol: "B",
        callers: [{ name: "shared", file: "src/s.ts", line: 1 }],
        callers_total: 1,
        endpoints_affected: ["GET /s"],
        crons_affected: [],
      },
      { symbol: "C", callers: [], callers_total: 0, endpoints_affected: [], crons_affected: [] },
    ],
    file_facts: [{ file: "src/s.ts", endpoints: ["GET /s"], crons: ["0 * * * *"] }],
    summary: "",
    degraded: false,
    reason: null,
    indexed_sha: "sha",
    ...over,
  };
}

describe("layoutBlastGraph", () => {
  it("places four columns left to right without overlaps; shared caller is one node with two edges", () => {
    const g = layoutBlastGraph(blast());
    const x = (k: string) => g.nodes.find((n) => n.kind === k)!.x;
    expect(x("symbol")).toBeLessThan(x("caller"));
    expect(x("caller")).toBeLessThan(x("endpoint"));
    expect(x("endpoint")).toBeLessThan(x("cron"));
    expect(g.columns.map((c) => [c.kind, c.count])).toEqual([["symbol", 2], ["caller", 2], ["endpoint", 1], ["cron", 1]]);
    expect(g.nodes.find((n) => n.id === "c:src/s.ts\u0000shared")).toMatchObject({ label: "shared", sub: "s.ts:1" });
    expect(g.nodes.filter((n) => n.kind === "symbol")).toHaveLength(2);
    expect(g.nodes.filter((n) => n.kind === "caller")).toHaveLength(2);
    expect(g.edges.filter((e) => e.to === "c:src/s.ts\u0000shared")).toHaveLength(2);
    const keys = g.nodes.map((n) => `${n.x}:${n.y}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(g.shown).toEqual({ symbols: 2, links: 3, leaves: 2 });
  });

  it("draws no endpoint edge for a caller without file_facts", () => {
    const g = layoutBlastGraph(blast({ file_facts: [] }));
    expect(g.nodes.some((n) => n.kind === "endpoint" || n.kind === "cron")).toBe(false);
    expect(g.edges.every((e) => e.from.startsWith("s:"))).toBe(true);
  });

  it("caps 40 symbols x 20 callers at 64 nodes and reports shown < total", () => {
    const downstream = Array.from({ length: 40 }, (_, i) => ({
      symbol: `S${i}`,
      callers: Array.from({ length: 20 }, (_, j) => ({ name: `c${i}_${j}`, file: `src/f${i}_${j}.ts`, line: 1 })),
      callers_total: 20,
      endpoints_affected: [],
      crons_affected: [],
    }));
    const file_facts = downstream.flatMap((d) =>
      d.callers.map((c) => ({ file: c.file, endpoints: [`GET /${c.name}`], crons: [] })),
    );
    const g = layoutBlastGraph(blast({ downstream, file_facts }));
    expect(g.nodes.length).toBeLessThanOrEqual(64);
    expect(g.shown.symbols).toBeLessThan(g.total.symbols);
    expect(g.shown.links).toBeLessThan(g.total.links);
  });

  it("centres the shorter column against the longer one", () => {
    const endpoints = Array.from({ length: 9 }, (_, i) => `GET /e${i}`);
    const g = layoutBlastGraph(blast({ file_facts: [{ file: "src/s.ts", endpoints, crons: [] }] }));
    const middle = (kind: string) => {
      const ys = g.nodes.filter((n) => n.kind === kind).map((n) => n.y);
      return (Math.min(...ys) + Math.max(...ys)) / 2;
    };
    expect(middle("caller")).toBe(middle("endpoint"));
  });

  it("traceNode lights up a node's whole path but not its siblings", () => {
    const g = layoutBlastGraph(blast());
    const shared = "c:src/s.ts\u0000shared";
    // A → own and shared → GET /s and the cron; B is not on A's path.
    const fromA = traceNode(g.edges, "s:A");
    expect([...fromA].sort()).toEqual(["c:src/o.ts\u0000own", shared, "cron:0 * * * *", "endpoint:GET /s", "s:A"].sort());
    // B → shared only; "own" is A's other caller, a sibling, and stays dark.
    const fromB = traceNode(g.edges, "s:B");
    expect(fromB.has(shared)).toBe(true);
    expect(fromB.has("c:src/o.ts\u0000own")).toBe(false);
    // An endpoint lights its caller and both symbols upstream.
    expect(traceNode(g.edges, "endpoint:GET /s")).toEqual(new Set(["endpoint:GET /s", shared, "s:A", "s:B"]));
  });

  it("is deterministic", () => {
    expect(layoutBlastGraph(blast())).toEqual(layoutBlastGraph(blast()));
  });
});

import type { PrBlast } from "@devdigest/shared";
import { blastTotals, definedIn, symbolLabel } from "./helpers";
import { GRAPH_GEOMETRY as G, GRAPH_LIMITS } from "./constants";

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** Possibly truncated text drawn in the box. */
  label: string;
  /** Full text for the `<title>` tooltip. */
  title: string;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  /** SVG cubic curve. */
  path: string;
}

export interface GraphCounts {
  symbols: number;
  links: number;
  leaves: number;
}

export interface BlastGraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
  shown: GraphCounts;
  total: GraphCounts;
}

export type GraphLimits = typeof GRAPH_LIMITS;

const STEP = G.nodeH + G.rowGap;
const COL_X = [G.pad, G.pad + G.nodeW + G.colGap, G.pad + 2 * (G.nodeW + G.colGap)] as const;

function truncate(text: string): string {
  return text.length > G.maxLabel ? `${text.slice(0, G.maxLabel - 1)}…` : text;
}

function curve(fromX: number, fromY: number, toX: number, toY: number): string {
  const x1 = fromX + G.nodeW;
  const y1 = fromY + G.nodeH / 2;
  const y2 = toY + G.nodeH / 2;
  const mid = (x1 + toX) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${toX} ${y2}`;
}

/** Pure three-column layout: changed symbol → caller → endpoint / cron. Same input, same output. */
export function layoutBlastGraph(blast: PrBlast, limits: GraphLimits = GRAPH_LIMITS): BlastGraphLayout {
  const totals = blastTotals(blast);
  const withCallers = blast.downstream.filter((d) => d.callers_total > 0);
  const total: GraphCounts = {
    symbols: withCallers.length,
    links: withCallers.reduce((n, d) => n + d.callers_total, 0),
    leaves: totals.endpoints + totals.crons,
  };
  const facts = new Map(blast.file_facts.map((f) => [f.file, f]));

  // Callers: one node per (file, name), in first-seen order.
  const callerIndex = new Map<string, { name: string; file: string; row: number }>();
  const links: Array<{ symbol: string; caller: string }> = [];
  const symbols = withCallers.slice(0, limits.symbols);
  for (const d of symbols) {
    const seen = new Set<string>();
    for (const c of d.callers.slice(0, limits.callersPerSymbol)) {
      const key = `${c.file}\u0000${c.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!callerIndex.has(key)) callerIndex.set(key, { name: c.name, file: c.file, row: callerIndex.size });
      links.push({ symbol: d.symbol, caller: key });
    }
  }

  // Leaves: endpoints and crons from the facts of the shown caller files only.
  const leafIndex = new Map<string, { kind: "endpoint" | "cron"; text: string; row: number }>();
  const leafLinks: Array<{ caller: string; leaf: string }> = [];
  for (const [key, c] of callerIndex) {
    const f = facts.get(c.file);
    if (!f) continue;
    const found = [
      ...f.endpoints.map((text) => ({ kind: "endpoint" as const, text })),
      ...f.crons.map((text) => ({ kind: "cron" as const, text })),
    ];
    for (const l of found) {
      const id = `${l.kind}:${l.text}`;
      if (!leafIndex.has(id)) {
        if (leafIndex.size >= limits.leaves) continue;
        leafIndex.set(id, { ...l, row: leafIndex.size });
      }
      leafLinks.push({ caller: key, leaf: id });
    }
  }

  // The shorter of the two right columns is centred against the longer one.
  const rows = Math.max(callerIndex.size, leafIndex.size);
  const centred = (row: number, count: number) => (row + (rows - count) / 2) * STEP + G.pad;
  const callerY = (key: string) => centred(callerIndex.get(key)?.row ?? 0, callerIndex.size);
  const leafY = (id: string) => centred(leafIndex.get(id)?.row ?? 0, leafIndex.size);
  const nodes: GraphNode[] = [];

  let prevY = -Infinity;
  const symbolPos = new Map<string, number>();
  for (const d of symbols) {
    const ys = links.filter((l) => l.symbol === d.symbol).map((l) => callerY(l.caller));
    const mean = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : G.pad;
    const y = Math.max(mean, prevY + STEP);
    prevY = y;
    symbolPos.set(d.symbol, y);
    const label = symbolLabel(d.symbol, definedIn(blast, d.symbol).kind);
    nodes.push({ id: `s:${d.symbol}`, kind: "symbol", label: truncate(label), title: label, x: COL_X[0], y });
  }
  for (const [key, c] of callerIndex) {
    nodes.push({ id: `c:${key}`, kind: "caller", label: truncate(c.name), title: `${c.name} · ${c.file}`, x: COL_X[1], y: callerY(key) });
  }
  for (const [id, l] of leafIndex) {
    nodes.push({ id: `l:${id}`, kind: l.kind, label: truncate(l.text), title: l.text, x: COL_X[2], y: leafY(id) });
  }

  const edges: GraphEdge[] = [
    ...links.map((l) => ({
      id: `s:${l.symbol}>c:${l.caller}`,
      path: curve(COL_X[0], symbolPos.get(l.symbol) ?? G.pad, COL_X[1], callerY(l.caller)),
    })),
    ...leafLinks.map((l) => ({
      id: `c:${l.caller}>l:${l.leaf}`,
      path: curve(COL_X[1], callerY(l.caller), COL_X[2], leafY(l.leaf)),
    })),
  ];

  const bottom = nodes.reduce((m, n) => Math.max(m, n.y + G.nodeH), 0);
  return {
    nodes,
    edges,
    width: COL_X[2] + G.nodeW + G.pad,
    height: bottom + G.pad,
    shown: { symbols: symbols.length, links: links.length, leaves: leafIndex.size },
    total,
  };
}

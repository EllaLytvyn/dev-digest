import type { PrBlast } from "@devdigest/shared";
import { blastTotals, definedIn, symbolLabel } from "./helpers";
import { GRAPH_GEOMETRY as G, GRAPH_LIMITS } from "./constants";

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron";

/** Column order, left to right. */
export const GRAPH_COLUMNS: readonly GraphNodeKind[] = ["symbol", "caller", "endpoint", "cron"];

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** Possibly truncated text drawn in the box. */
  label: string;
  /** Second, muted line: `file:line` of a caller. */
  sub?: string;
  /** Full text for the tooltip and the accessible name. */
  title: string;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  /** SVG cubic curve. */
  path: string;
}

export interface GraphCounts {
  symbols: number;
  links: number;
  leaves: number;
}

export interface GraphColumn {
  kind: GraphNodeKind;
  /** Nodes drawn in this column. */
  count: number;
  x: number;
}

export interface BlastGraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  columns: GraphColumn[];
  width: number;
  height: number;
  shown: GraphCounts;
  total: GraphCounts;
}

export type GraphLimits = typeof GRAPH_LIMITS;

const STEP = G.nodeH + G.rowGap;
const TOP = G.pad + G.header;
const colX = (kind: GraphNodeKind) => G.pad + GRAPH_COLUMNS.indexOf(kind) * (G.nodeW + G.colGap);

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

const basename = (file: string) => file.slice(file.lastIndexOf("/") + 1);

/**
 * Pure four-column layout: changed symbol → caller → endpoint, and caller → cron.
 * Only symbols with callers are drawn; caller → endpoint / cron edges come from the
 * `file_facts` of that caller's file, so no edge is invented. Same input, same output.
 */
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
  const callers = new Map<string, { name: string; file: string; line: number; row: number }>();
  const links: Array<{ symbol: string; caller: string }> = [];
  const symbols = withCallers.slice(0, limits.symbols);
  for (const d of symbols) {
    const seen = new Set<string>();
    for (const c of d.callers.slice(0, limits.callersPerSymbol)) {
      const key = `${c.file}\u0000${c.name}`;
      if (seen.has(key)) continue;
      if (!callers.has(key)) {
        if (callers.size >= limits.callers) continue;
        callers.set(key, { name: c.name, file: c.file, line: c.line, row: callers.size });
      }
      seen.add(key);
      links.push({ symbol: d.symbol, caller: key });
    }
  }

  // Leaves: endpoints and crons from the facts of the drawn caller files only.
  const leaves = { endpoint: new Map<string, number>(), cron: new Map<string, number>() };
  const leafLinks: Array<{ caller: string; leaf: string; kind: "endpoint" | "cron" }> = [];
  for (const [key, c] of callers) {
    const f = facts.get(c.file);
    if (!f) continue;
    const found = [
      ...f.endpoints.map((text) => ({ kind: "endpoint" as const, text })),
      ...f.crons.map((text) => ({ kind: "cron" as const, text })),
    ];
    for (const l of found) {
      const column = leaves[l.kind];
      if (!column.has(l.text)) {
        if (leaves.endpoint.size + leaves.cron.size >= limits.leaves) continue;
        column.set(l.text, column.size);
      }
      leafLinks.push({ caller: key, leaf: l.text, kind: l.kind });
    }
  }

  // Each right-hand column is centred against the tallest one.
  const rows = Math.max(callers.size, leaves.endpoint.size, leaves.cron.size, 1);
  const centred = (row: number, count: number) => TOP + (row + (rows - count) / 2) * STEP;
  const callerY = (key: string) => centred(callers.get(key)?.row ?? 0, callers.size);
  const leafY = (kind: "endpoint" | "cron", text: string) =>
    centred(leaves[kind].get(text) ?? 0, leaves[kind].size);

  const nodes: GraphNode[] = [];
  const symbolY = new Map<string, number>();
  let prevY = -Infinity;
  for (const d of symbols) {
    // A symbol sits level with the middle of its callers, never on top of the one above.
    const ys = links.filter((l) => l.symbol === d.symbol).map((l) => callerY(l.caller));
    const mean = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : TOP;
    const y = Math.max(mean, prevY + STEP, TOP);
    prevY = y;
    symbolY.set(d.symbol, y);
    const def = definedIn(blast, d.symbol);
    const label = symbolLabel(d.symbol, def.kind);
    const title = [label, def.kind && `(${def.kind})`, def.files && `— ${def.files}`].filter(Boolean).join(" ");
    nodes.push({ id: `s:${d.symbol}`, kind: "symbol", label: truncate(label), title, x: colX("symbol"), y });
  }
  for (const [key, c] of callers) {
    nodes.push({
      id: `c:${key}`,
      kind: "caller",
      label: truncate(c.name),
      sub: truncate(`${basename(c.file)}:${c.line}`),
      title: `${c.name} — ${c.file}:${c.line}`,
      x: colX("caller"),
      y: callerY(key),
    });
  }
  for (const kind of ["endpoint", "cron"] as const) {
    for (const text of leaves[kind].keys()) {
      nodes.push({ id: `${kind}:${text}`, kind, label: truncate(text), title: text, x: colX(kind), y: leafY(kind, text) });
    }
  }

  const edges: GraphEdge[] = [
    ...links.map((l) => {
      const from = `s:${l.symbol}`;
      const to = `c:${l.caller}`;
      return { id: `${from}>${to}`, from, to, path: curve(colX("symbol"), symbolY.get(l.symbol) ?? TOP, colX("caller"), callerY(l.caller)) };
    }),
    ...leafLinks.map((l) => {
      const from = `c:${l.caller}`;
      const to = `${l.kind}:${l.leaf}`;
      return { id: `${from}>${to}`, from, to, path: curve(colX("caller"), callerY(l.caller), colX(l.kind), leafY(l.kind, l.leaf)) };
    }),
  ];

  const bottom = nodes.reduce((m, n) => Math.max(m, n.y + G.nodeH), TOP);
  return {
    nodes,
    edges,
    columns: GRAPH_COLUMNS.map((kind) => ({ kind, count: nodes.filter((n) => n.kind === kind).length, x: colX(kind) })),
    width: colX("cron") + G.nodeW + G.pad,
    height: bottom + G.pad,
    shown: { symbols: symbols.length, links: links.length, leaves: leaves.endpoint.size + leaves.cron.size },
    total,
  };
}

/**
 * What a node touches: everything upstream of it plus everything downstream.
 * Siblings are left out (hovering one caller does not light up the other callers of its symbol).
 */
export function traceNode(edges: readonly GraphEdge[], id: string): Set<string> {
  const lit = new Set([id]);
  const walk = (start: string, next: (e: GraphEdge) => [string, string]) => {
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const e of edges) {
        const [from, to] = next(e);
        if (from === cur && !lit.has(to)) {
          lit.add(to);
          queue.push(to);
        }
      }
    }
  };
  walk(id, (e) => [e.from, e.to]);
  walk(id, (e) => [e.to, e.from]);
  return lit;
}

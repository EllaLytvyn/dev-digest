"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PrBlast } from "@devdigest/shared";
import { GRAPH_GEOMETRY as G } from "./constants";
import { GRAPH_COLUMNS, layoutBlastGraph, traceNode, type GraphNodeKind } from "./graph-layout";
import { blastTotals } from "./helpers";
import { s } from "./styles";

/** Border colour per column; the legend and the column headers use the same one. */
export const GRAPH_COLOR: Record<GraphNodeKind, string> = {
  symbol: "var(--accent)",
  caller: "var(--border-strong)",
  endpoint: "var(--ok)",
  cron: "var(--warn)",
};

const HEADER_COLOR: Record<GraphNodeKind, string> = { ...GRAPH_COLOR, caller: "var(--text-muted)" };
const DIM = 0.22;

/**
 * Four-column SVG map. Hovering or focusing a node lights up everything upstream and
 * downstream of it and dims the rest. Tab moves between nodes.
 */
export function BlastGraph({ blast, autoFocus = false }: { blast: PrBlast; autoFocus?: boolean }) {
  const t = useTranslations("blast");
  const layout = React.useMemo(() => layoutBlastGraph(blast), [blast]);
  const [active, setActive] = React.useState<string | null>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  // Focus goes to the graph itself, not to a node, so nothing lights up until the user moves.
  React.useEffect(() => {
    if (autoFocus) scroller.current?.focus();
  }, [autoFocus]);
  const lit = React.useMemo(() => (active ? traceNode(layout.edges, active) : null), [active, layout.edges]);
  const totals = blastTotals(blast);
  const { shown, total } = layout;
  const trimmed = shown.symbols < total.symbols || shown.links < total.links || shown.leaves < total.leaves;
  const label = t("graph.ariaLabel", { symbols: totals.symbols, callers: totals.callers, endpoints: totals.endpoints, crons: totals.crons });

  return (
    <div style={s.graphWrap}>
      <div ref={scroller} tabIndex={-1} style={s.graphScroll}>
        <svg
          role="group"
          aria-label={label}
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={s.graphSvg}
          onMouseLeave={() => setActive(null)}
        >
          {layout.columns.map((c) => (
            <text
              key={c.kind}
              x={c.x + 2}
              y={G.pad + 12}
              fontSize={11}
              fontWeight={600}
              letterSpacing={0.8}
              fill={HEADER_COLOR[c.kind]}
            >
              {t(`graph.column.${c.kind}`, { count: c.count }).toUpperCase()}
            </text>
          ))}
          <g fill="none" strokeWidth={1.4}>
            {layout.edges.map((e) => {
              const on = lit ? lit.has(e.from) && lit.has(e.to) : false;
              return (
                <path
                  key={e.id}
                  d={e.path}
                  data-lit={on || undefined}
                  stroke={on ? "var(--accent)" : "var(--border-strong)"}
                  opacity={lit && !on ? DIM : on ? 1 : 0.7}
                  style={s.graphEdge}
                />
              );
            })}
          </g>
          {layout.nodes.map((n) => {
            const dim = lit !== null && !lit.has(n.id);
            const focused = n.id === active;
            return (
              <g
                key={n.id}
                transform={`translate(${n.x} ${n.y})`}
                tabIndex={0}
                aria-label={n.title}
                data-dim={dim || undefined}
                opacity={dim ? DIM : 1}
                style={s.graphNode}
                onMouseEnter={() => setActive(n.id)}
                onFocus={() => setActive(n.id)}
                onBlur={() => setActive((a) => (a === n.id ? null : a))}
              >
                <title>{n.title}</title>
                <rect
                  width={G.nodeW}
                  height={G.nodeH}
                  rx={8}
                  fill="var(--bg-surface)"
                  stroke={GRAPH_COLOR[n.kind]}
                  strokeWidth={focused ? 2.5 : 1.4}
                />
                <text
                  x={14}
                  y={n.sub ? G.nodeH / 2 - 7 : G.nodeH / 2}
                  dominantBaseline="central"
                  fontSize={12.5}
                  fontWeight={n.kind === "symbol" ? 700 : 500}
                  fontFamily="var(--font-mono, monospace)"
                  fill="var(--text-primary)"
                >
                  {n.label}
                </text>
                {n.sub && (
                  <text
                    x={14}
                    y={G.nodeH / 2 + 9}
                    dominantBaseline="central"
                    fontSize={11}
                    fontFamily="var(--font-mono, monospace)"
                    fill="var(--text-muted)"
                  >
                    {n.sub}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <ul style={s.legend}>
        {GRAPH_COLUMNS.map((kind) => (
          <li key={kind} style={s.legendItem}>
            <span aria-hidden style={s.legendSwatch(GRAPH_COLOR[kind])} />
            {t(`graph.legend.${kind}`)}
          </li>
        ))}
      </ul>
      {trimmed && (
        <p style={s.graphNote}>
          {t("graph.truncated", {
            symbols: shown.symbols,
            totalSymbols: total.symbols,
            links: shown.links,
            totalLinks: total.links,
            leaves: shown.leaves,
            totalLeaves: total.leaves,
          })}
        </p>
      )}
    </div>
  );
}

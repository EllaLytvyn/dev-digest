"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PrBlast } from "@devdigest/shared";
import { GRAPH_GEOMETRY as G } from "./constants";
import { layoutBlastGraph, type GraphNodeKind } from "./graph-layout";
import { blastTotals } from "./helpers";
import { s } from "./styles";

const LEGEND: ReadonlyArray<{ kind: GraphNodeKind; key: string }> = [
  { kind: "symbol", key: "graph.legend.symbol" },
  { kind: "caller", key: "graph.legend.caller" },
  { kind: "endpoint", key: "graph.legend.endpoint" },
  { kind: "cron", key: "graph.legend.cron" },
];

const STROKE: Record<GraphNodeKind, string> = {
  symbol: "var(--accent)",
  caller: "var(--border-strong)",
  endpoint: "var(--accent)",
  cron: "var(--warn)",
};

export function BlastGraph({ blast }: { blast: PrBlast }) {
  const t = useTranslations("blast");
  const layout = React.useMemo(() => layoutBlastGraph(blast), [blast]);
  const totals = blastTotals(blast);
  const { shown, total } = layout;
  const trimmed = shown.symbols < total.symbols || shown.links < total.links || shown.leaves < total.leaves;
  const label = t("graph.ariaLabel", { symbols: totals.symbols, callers: totals.callers, endpoints: totals.endpoints, crons: totals.crons });

  return (
    <div style={s.graphWrap}>
      <div style={s.graphScroll} tabIndex={0}>
        <svg role="img" aria-label={label} viewBox={`0 0 ${layout.width} ${layout.height}`} style={s.graphSvg(layout.width)}>
          <g fill="none" stroke="var(--border-strong)" strokeWidth={1.25} opacity={0.7}>
            {layout.edges.map((e) => (
              <path key={e.id} d={e.path} />
            ))}
          </g>
          {layout.nodes.map((n) => (
            <g key={n.id} transform={`translate(${n.x} ${n.y})`}>
              <title>{n.title}</title>
              <rect width={G.nodeW} height={G.nodeH} rx={8} fill="var(--bg-surface)" stroke={STROKE[n.kind]} strokeWidth={1.25} />
              <text
                x={G.nodeW / 2}
                y={G.nodeH / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={11.5}
                fontFamily="var(--font-mono, monospace)"
                fill="var(--text-primary)"
              >
                {n.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <ul style={s.legend}>
        {LEGEND.map(({ kind, key }) => (
          <li key={kind} style={s.legendItem}>
            <span aria-hidden style={s.legendDot(STROKE[kind])} />
            {t(key)}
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

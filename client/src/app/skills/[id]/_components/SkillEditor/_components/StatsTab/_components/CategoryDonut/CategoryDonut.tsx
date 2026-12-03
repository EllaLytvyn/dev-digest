/* CategoryDonut — findings by category as COUNTS (D10: the design's `$` is a
   mistake). The UI-kit Donut always formats values as money (`$52.00`), so this
   one renders the same ring with an integer legend. */
"use client";

import React from "react";
import { Cell, Pie, PieChart } from "recharts";
import type { CategorySlice } from "../../helpers";

const SIZE = 130;
const STROKE = 22;

export function CategoryDonut({ slices }: { slices: CategorySlice[] }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
      <PieChart width={SIZE} height={SIZE}>
        <Pie
          data={slices}
          dataKey="value"
          nameKey="label"
          cx="50%"
          cy="50%"
          innerRadius={(SIZE - STROKE) / 2 - STROKE / 2}
          outerRadius={(SIZE - STROKE) / 2 + STROKE / 2}
          startAngle={90}
          endAngle={-270}
          isAnimationActive={false}
          stroke="none"
        >
          {slices.map((sl) => (
            <Cell key={sl.label} fill={sl.color} />
          ))}
        </Pie>
      </PieChart>
      <ul style={{ display: "flex", flexDirection: "column", gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
        {slices.map((sl) => (
          <li key={sl.label} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: sl.color }} />
            <span style={{ color: "var(--text-secondary)", minWidth: 64 }}>{sl.label}</span>
            <span className="mono tnum" style={{ color: "var(--text-primary)", fontWeight: 600 }}>
              {sl.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

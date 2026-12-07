/* AgentCard — name, enabled toggle, delete; description; model and skill count;
   `N runs · X% accept · $Y avg` over the agent's finished runs (no data → "—"). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Badge, Toggle } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useDeleteAgent } from "@/lib/hooks/agents";
import { formatCost } from "@/lib/format-cost";
import { acceptColor, formatRate } from "@/lib/skills";
import { modelColor, modelName } from "./helpers";
import { s } from "./styles";

export function AgentCard({
  ag,
  active,
  skillCount,
  onClick,
  onToggle,
}: {
  ag: Agent;
  active?: boolean;
  skillCount?: number;
  onClick?: () => void;
  onToggle?: (enabled: boolean) => void;
}) {
  const t = useTranslations("agents");
  const del = useDeleteAgent();
  const color = modelColor(ag.model);
  return (
    <div onClick={onClick} style={s.card(!!active, ag.enabled)}>
      <div style={s.headerRow}>
        <div style={s.iconBox}>
          <Icon.Cpu size={15} />
        </div>
        <span style={s.name}>{ag.name}</span>
        {onToggle && (
          <div onClick={(e) => e.stopPropagation()}>
            <Toggle on={ag.enabled} onChange={onToggle} size={14} />
          </div>
        )}
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (window.confirm(`Delete agent "${ag.name}"? This cannot be undone.`)) del.mutate(ag.id);
          }}
          disabled={del.isPending}
          title="Delete agent"
          aria-label="Delete agent"
          style={{
            background: "none",
            border: "none",
            cursor: del.isPending ? "not-allowed" : "pointer",
            color: "var(--text-muted)",
            display: "inline-flex",
            padding: 4,
          }}
        >
          <Icon.Trash size={14} style={del.isPending ? { animation: "ddspin 1s linear infinite" } : undefined} />
        </button>
      </div>
      <div style={s.description}>{ag.description || t("card.noDescription")}</div>
      <div style={s.metaRow}>
        <span className="mono" style={s.modelChip(color)} title={ag.model}>
          {modelName(ag.model)}
        </span>
        {skillCount != null && (
          <Badge color="var(--text-secondary)" icon="Sparkles" style={s.skills}>
            {t("card.skillCount", { count: skillCount })}
          </Badge>
        )}
      </div>
      {ag.run_count != null && (
        <div style={s.stats}>
          <span>{t("card.runs", { count: ag.run_count })}</span>
          <span>·</span>
          <span style={s.accept(acceptColor(ag.accept_rate))}>
            {t("card.accept", { rate: formatRate(ag.accept_rate) })}
          </span>
          <span>·</span>
          <span>{t("card.avgCost", { cost: formatCost(ag.avg_cost_usd) })}</span>
        </div>
      )}
    </div>
  );
}

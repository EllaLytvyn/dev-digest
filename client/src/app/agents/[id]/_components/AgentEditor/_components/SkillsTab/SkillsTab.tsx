/* SkillsTab — which workspace skills this agent injects, and in what order
   (client spec M2 §10, T1–T8). Checkbox = link; drag the ≡ handle or press
   Alt+↑/↓ on a focused row to reorder linked skills. Each change POSTs the
   whole ordered set (optimistic, rolled back on error). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { useSkills } from "@/lib/hooks/skills";
import { SkillRow } from "./_components/SkillRow";
import { countEnabledLinked, matchesFilter, moveLinked, orderForAgentTab, toggleLinked } from "./helpers";
import { useLinkedSkillIds } from "./useLinkedSkillIds";
import { useReorderDnd } from "./useReorderDnd";
import { s } from "./styles";

export function SkillsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents");
  const skills = useSkills();
  const { linkedIds, save, ...links } = useLinkedSkillIds(agentId);
  const [filter, setFilter] = React.useState("");

  const filtering = filter.trim() !== "";
  const rows = orderForAgentTab(skills.data ?? [], linkedIds);
  const visible = rows.filter((r) => matchesFilter(r.skill, filter));
  // Linked ids that still exist — what every save sends (drops deleted skills).
  const currentIds = rows.filter((r) => r.linked).map((r) => r.skill.id);

  // Keep keyboard focus on a row after Alt+↑/↓ moves it (React may move its DOM node).
  const rowEls = React.useRef(new Map<string, HTMLLIElement>());
  const refocusId = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (refocusId.current) rowEls.current.get(refocusId.current)?.focus();
    refocusId.current = null;
  }, [linkedIds]);

  const dnd = useReorderDnd((draggedId, targetId) =>
    save(moveLinked(currentIds, draggedId, currentIds.indexOf(targetId))),
  );

  const move = (id: string, delta: -1 | 1) => {
    const from = currentIds.indexOf(id);
    const to = from + delta;
    if (from === -1 || to < 0 || to >= currentIds.length) return;
    refocusId.current = id;
    save(moveLinked(currentIds, id, to));
  };

  if (skills.isLoading || links.isLoading) {
    return (
      <div style={s.wrap}>
        <Skeleton height={24} width={200} />
        <div style={{ height: 16 }} />
        <Skeleton height={180} />
      </div>
    );
  }
  if (skills.isError || links.isError) {
    return (
      <ErrorState
        body={t("skills.loadError")}
        onRetry={() => {
          void skills.refetch();
          void links.refetch();
        }}
      />
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon="Sparkles"
        title={t("skills.emptyTitle")}
        body={
          <>
            {t("skills.emptyBody")}{" "}
            <Link href="/skills" style={s.emptyLink}>
              {t("skills.emptyCta")}
            </Link>
          </>
        }
      />
    );
  }

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        <Badge color="var(--accent)">
          {t("skills.enabledCount", { enabled: countEnabledLinked(rows), total: rows.length })}
        </Badge>
        <div style={s.search}>
          <Icon.Search size={13} style={s.searchIcon} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("skills.filterPlaceholder")}
            aria-label={t("skills.filterPlaceholder")}
            style={s.searchInput}
          />
        </div>
      </div>
      <p style={s.hint}>
        {t("skills.orderHint")}
        {filtering && <span style={s.filterNote}> {t("skills.reorderDisabled")}</span>}
      </p>
      {visible.length === 0 ? (
        <div style={s.noMatches}>{t("skills.noMatches", { q: filter.trim() })}</div>
      ) : (
        <ul style={s.list}>
          {visible.map((row) => {
            const id = row.skill.id;
            const reorderable = row.linked && !filtering;
            return (
              <SkillRow
                key={id}
                ref={(el: HTMLLIElement | null) => {
                  if (el) rowEls.current.set(id, el);
                  else rowEls.current.delete(id);
                }}
                row={row}
                reorderable={reorderable}
                dropTarget={reorderable && dnd.overId === id && dnd.dragId !== id}
                dragging={dnd.dragId === id}
                onToggle={(linked) => save(toggleLinked(currentIds, id, linked))}
                onMove={(delta) => move(id, delta)}
                rowProps={dnd.rowProps(id)}
                handleProps={dnd.handleProps(id)}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}

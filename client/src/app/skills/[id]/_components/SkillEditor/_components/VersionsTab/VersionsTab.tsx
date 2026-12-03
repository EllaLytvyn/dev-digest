/* VersionsTab — body snapshots, newest first (§8). The current version is
   marked and has no actions; older ones can be diffed against the current body
   or restored — which creates a NEW version with that body (nothing is
   deleted, D8). Restore is blocked while Config has unsaved changes (V4). */
"use client";

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill, SkillVersion } from "@devdigest/shared";
import { useRestoreSkillVersion, useSkillVersions } from "@/lib/hooks/skills";
import { queryKeys } from "@/lib/hooks/keys";
import { useToast } from "@/lib/toast";
import { VersionDiffModal } from "../VersionDiffModal";
import { formatDay } from "./helpers";
import { s } from "./styles";

export function VersionsTab({ skill, restoreBlocked }: { skill: Skill; restoreBlocked: boolean }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const qc = useQueryClient();
  const { data: versions, isLoading, isError, refetch } = useSkillVersions(skill.id);
  const restore = useRestoreSkillVersion();
  const [diffOf, setDiffOf] = React.useState<SkillVersion | null>(null);

  const onRestore = (v: SkillVersion) => {
    const next = skill.version + 1;
    if (!window.confirm(t("versions.restoreConfirm", { version: v.version, next }))) return;
    restore.mutate(
      { id: skill.id, version: v.version },
      {
        onSuccess: (updated) => {
          qc.setQueryData<Skill>(queryKeys.skill(skill.id), (old) => ({ ...old, ...updated }));
          toast.success(t("versions.restoredToast", { version: v.version, next: updated.version }));
        },
      },
    );
  };

  if (isLoading) return <Skeleton height={180} />;
  if (isError || !versions) return <ErrorState body={t("versions.loadError")} onRetry={() => refetch()} />;

  return (
    <div style={s.wrap}>
      {diffOf && (
        <VersionDiffModal
          fromVersion={diffOf.version}
          fromBody={diffOf.body}
          toVersion={skill.version}
          toBody={skill.body}
          onClose={() => setDiffOf(null)}
        />
      )}
      <div style={s.titleRow}>
        <h3 style={s.h3}>{t("versions.title")}</h3>
        <Badge>{t("versions.count", { count: versions.length })}</Badge>
      </div>
      <p style={s.subtitle}>{t("versions.subtitle")}</p>
      {versions.length === 0 && <div style={s.muted}>{t("versions.empty")}</div>}
      <ul style={s.list}>
        {versions.map((v) => {
          const current = v.version === skill.version;
          return (
            <li key={v.version} style={s.row(current)} aria-label={`v${v.version}`}>
              <Badge icon="GitCommit" mono>
                v{v.version}
              </Badge>
              <div style={s.main}>
                {v.message ? (
                  <div style={s.message} title={v.message}>
                    {v.message}
                  </div>
                ) : (
                  <div style={s.noMessage}>{t("versions.noMessage")}</div>
                )}
                <div className="mono" style={s.date}>
                  {formatDay(v.created_at)}
                </div>
              </div>
              {current ? (
                <Badge color="var(--ok)" bg="var(--ok-bg)" dot>
                  {t("versions.current")}
                </Badge>
              ) : (
                <div style={s.actions}>
                  <Button kind="ghost" size="sm" icon="Eye" onClick={() => setDiffOf(v)}>
                    {t("versions.diff")}
                  </Button>
                  <span title={restoreBlocked ? t("versions.restoreBlocked") : undefined}>
                    <Button
                      kind="secondary"
                      size="sm"
                      icon="History"
                      onClick={() => onRestore(v)}
                      disabled={restoreBlocked || restore.isPending}
                    >
                      {t("versions.restore")}
                    </Button>
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

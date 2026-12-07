/* ConventionsView — the Conventions page: never scanned / scanning / failed /
   nothing found / list of suggested rules, and the "Create skill" dialog. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import {
  useConventions,
  useExtractConventions,
  useIsExtracting,
  useUpdateConvention,
} from "@/lib/hooks/conventions";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { useToast } from "@/lib/toast";
import { ConventionCard } from "../ConventionCard";
import { CreateSkillModal } from "../CreateSkillModal";
import { SKELETON_CARDS } from "./constants";
import { ago } from "./helpers";
import { s } from "./styles";

export function ConventionsView({ repoId }: { repoId: string }) {
  const t = useTranslations("conventions");
  const toast = useToast();
  const router = useRouter();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const { data, isLoading, isError, error, refetch } = useConventions(repoId, !repoNotFound);
  const extract = useExtractConventions(repoId);
  const scanning = useIsExtracting(repoId);
  const update = useUpdateConvention(repoId);
  const [modalOpen, setModalOpen] = React.useState(false);

  const repoName = activeRepo?.full_name ?? t("page.repoFallback");
  const candidates = data?.candidates ?? [];
  const accepted = candidates.filter((c) => c.accepted);
  const scan = data?.scan ?? null;

  const run = () =>
    extract.mutate(undefined, {
      onSuccess: ({ dropped }) => {
        if (dropped > 0) toast.info(t("page.dropped", { count: dropped }));
      },
    });
  const deselectAll = () => accepted.forEach((c) => update.mutate({ id: c.id, patch: { decision: "pending" } }));

  const crumb = [{ label: t("page.crumbLab") }, { label: t("page.crumbConventions") }];
  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const since = scan && ago(scan.scanned_at, Date.now());
  const subtitle =
    scan && since
      ? t("page.detected", { count: scan.sample_files, ago: t(`page.ago.${since.unit}`, { count: since.count }) })
      : t("page.subtitle");

  return (
    <AppShell crumb={crumb}>
      <div style={s.wrap}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>
              {t("page.headingPrefix")}
              <span className="mono" style={s.repo}>
                {repoName}
              </span>
            </h1>
            <p style={s.subtitle}>{subtitle}</p>
          </div>
          {scan && (
            <Button kind="secondary" icon="RefreshCw" loading={scanning} onClick={run}>
              {scanning ? t("page.scanning") : t("page.rescan")}
            </Button>
          )}
        </div>

        {extract.isError && !scanning && (
          <div role="alert" style={s.error}>
            <span style={s.errorText}>
              <strong>{t("page.extractionFailed")}.</strong> {extract.error.message}
            </span>
            <Button size="sm" icon="RefreshCw" onClick={run}>
              {t("page.retry")}
            </Button>
          </div>
        )}

        {isLoading ? (
          <div style={s.list}>
            {Array.from({ length: SKELETON_CARDS }, (_, i) => (
              <Skeleton key={i} height={180} />
            ))}
          </div>
        ) : isError ? (
          <ErrorState title={t("page.loadError")} body={error.message} onRetry={() => void refetch()} />
        ) : candidates.length === 0 ? (
          <EmptyState
            icon="ListChecks"
            title={scan ? t("page.nothingFound.title") : t("page.empty.title")}
            body={scan ? t("page.nothingFound.body") : t("page.empty.body")}
            cta={scan ? undefined : scanning ? t("page.scanning") : t("page.empty.cta")}
            onCta={run}
            ctaLoading={scanning}
          />
        ) : (
          <>
            <div style={s.toolbar}>
              <Button kind="ghost" icon="X" disabled={accepted.length === 0} onClick={deselectAll}>
                {t("page.deselectAll")}
              </Button>
              <span style={s.count} aria-live="polite">
                {t("page.acceptedCount", { accepted: accepted.length, total: candidates.length })}
              </span>
              <Button
                kind="primary"
                icon="Sparkles"
                disabled={accepted.length === 0 || update.isPending}
                title={accepted.length === 0 ? t("page.createSkillHint") : undefined}
                onClick={() => setModalOpen(true)}
              >
                {t("page.createSkill")}
              </Button>
            </div>
            <div style={s.list}>
              {candidates.map((c) => (
                <ConventionCard
                  key={c.id}
                  candidate={c}
                  repoFullName={repoName}
                  defaultBranch={activeRepo?.default_branch ?? "HEAD"}
                  onPatch={(patch) => update.mutate({ id: c.id, patch })}
                  onSaveEvidence={(evidence_snippet) => update.mutateAsync({ id: c.id, patch: { evidence_snippet } })}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {modalOpen && (
        <CreateSkillModal
          repoId={repoId}
          repoFullName={repoName}
          accepted={accepted}
          onClose={() => setModalOpen(false)}
          onCreated={(skill) => {
            toast.success(t(skill.enabled ? "modal.createdOn" : "modal.createdOff", { name: skill.name }));
            router.push(`/skills/${skill.id}?tab=config`);
          }}
        />
      )}
    </AppShell>
  );
}

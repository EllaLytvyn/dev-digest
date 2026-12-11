/* FileCard — one collapsible file in the diff: header (path, findings per severity,
   comment count, +/- stat) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { SeverityCounts } from "@/components/findings-summary";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES, type BulkToggle } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { findingKey, partitionFindings, topSeverity, type DiffFindingApi } from "../findings";
import type { FindingRecord } from "@devdigest/shared";
import { s, chevronFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";
import { OutsideDiffFindings } from "../OutsideDiffFindings";

const NO_FINDINGS: FindingRecord[] = [];

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

/** Findings anchored to a parsed line (findings always sit on the RIGHT/new side). */
function findingsForLine(ln: Line, matched: Map<string, FindingRecord[]>): FindingRecord[] {
  if (matched.size === 0 || ln.kind === "hunk") return NO_FINDINGS;
  const key = findingKey({ start_line: ln.newNo ?? -1 });
  return (ln.kind === "add" || ln.kind === "ctx") && key ? (matched.get(key) ?? NO_FINDINGS) : NO_FINDINGS;
}

export function FileCard({
  file,
  commenting,
  findings,
  hasFindings,
  bulk,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  hasFindings?: boolean;
  bulk?: BulkToggle | null;
}) {
  const t = useTranslations("shell");
  const tp = useTranslations("prReview");
  const [open, setOpen] = React.useState(
    bulk?.open ?? (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const [bulkVersion, setBulkVersion] = React.useState(bulk?.version);
  if (bulk && bulk.version !== bulkVersion) {
    setBulkVersion(bulk.version);
    setOpen(bulk.open);
  }
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const renderedKeys = React.useMemo(() => {
    const keys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) keys.add(k);
    return keys;
  }, [lines]);

  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, renderedKeys]);

  const allFindings = findings?.findings ?? NO_FINDINGS;
  const fileFindings = React.useMemo(
    () => allFindings.filter((f) => f.file === file.path),
    [allFindings, file.path],
  );
  const { matched: matchedFindings, outside } = React.useMemo(
    () => partitionFindings(fileFindings, renderedKeys),
    [fileFindings, renderedKeys],
  );

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div style={s.fileCard}>
      <div onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        {hasFindings && (
          <span
            role="img"
            aria-label={tp("smartDiff.fileHasFindings")}
            title={tp("smartDiff.fileHasFindings")}
            style={s.findingDot(topSeverity(fileFindings))}
          />
        )}
        {fileFindings.length > 0 && (
          <span style={s.fileFindings}>
            <SeverityCounts findings={fileFindings} />
          </span>
        )}
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
      </div>
      {open && (
        <div style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                findings={findingsForLine(ln, matchedFindings)}
                findingApi={findings}
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findings && findings.show && outside.length > 0 && (
            <OutsideDiffFindings findings={outside} api={findings} />
          )}
        </div>
      )}
    </div>
  );
}

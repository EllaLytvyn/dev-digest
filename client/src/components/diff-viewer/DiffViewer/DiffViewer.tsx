/* DiffViewer — basic GitHub-style unified diff viewer. Renders real PrFile.patch
   (unified-diff text from the F1 API) as a list of collapsible FileCards.
   Optional inline comments (Files changed tab): hover a line → "+" → comment,
   posted live to GitHub; existing GitHub review comments render inline.
   With `order="smart"` + a smart-diff, files are grouped by role. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { SmartDiff } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { type DiffCommentApi } from "../comments";
import { topSeverity, type DiffFindingApi } from "../findings";
import type { BulkToggle, DiffOrder } from "../constants";
import { findingPaths, groupFiles } from "../grouping";
import { s } from "../styles";
import { FileCard } from "../FileCard";
import { GroupSection } from "../GroupSection";

export function DiffViewer({
  files,
  commenting,
  findings,
  smartDiff,
  order = "original",
}: {
  files: PrFile[];
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  smartDiff?: SmartDiff | null;
  order?: DiffOrder;
}) {
  const t = useTranslations("shell");
  const withFindings = React.useMemo(() => findingPaths(smartDiff), [smartDiff]);
  const groups = React.useMemo(
    () => (order === "smart" && smartDiff ? groupFiles(smartDiff, files ?? []) : null),
    [order, smartDiff, files],
  );

  if (!files || files.length === 0) {
    return <div style={s.empty}>{t("diffViewer.noChangedFiles")}</div>;
  }

  const card = (f: PrFile, bulk?: BulkToggle | null) => (
    <FileCard
      key={f.path}
      file={f}
      commenting={commenting}
      findings={findings}
      hasFindings={withFindings.has(f.path)}
      bulk={bulk}
    />
  );

  if (groups) {
    return (
      <div style={s.list}>
        {groups.map((g) => (
          <GroupSection
            key={g.role}
            role={g.role}
            fileCount={g.files.length}
            filesWithFindings={g.filesWithFindings}
            severity={topSeverity((findings?.findings ?? []).filter((f) => g.files.some((x) => x.path === f.file)))}
          >
            {(bulk) => g.files.map((f) => card(f, bulk))}
          </GroupSection>
        ))}
      </div>
    );
  }

  return <div style={s.list}>{files.map((f) => card(f))}</div>;
}

/* OutsideDiffFindings — footer list for findings whose line is not in this
   file's patch, so nothing the review found is silently dropped. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import { cs } from "../comments";
import type { DiffFindingApi } from "../findings";
import { FindingComment } from "../FindingComment";

export function OutsideDiffFindings({
  findings,
  api,
}: {
  findings: FindingRecord[];
  api: DiffFindingApi;
}) {
  const t = useTranslations("prReview");
  if (findings.length === 0) return null;
  return (
    <div style={cs.outdatedWrap}>
      <span style={cs.outdatedTitle}>{t("smartDiff.outsideDiffTitle")}</span>
      {findings.map((f) => (
        <FindingComment key={f.id} f={f} api={api} />
      ))}
    </div>
  );
}

/* GroupSection — one role group in the Smart Diff view: sticky collapsible header
   (role label, files-with-findings badge, file count) and its FileCards. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { SmartDiffRole } from "@devdigest/shared";
import { COLLAPSED_ROLES, ROLE_LABEL_KEY } from "../constants";
import { chevronFor } from "../styles";
import { gs } from "./styles";

export function GroupSection({
  role,
  fileCount,
  filesWithFindings,
  children,
}: {
  role: SmartDiffRole;
  fileCount: number;
  filesWithFindings: number;
  children: React.ReactNode;
}) {
  const t = useTranslations("prReview");
  const [open, setOpen] = React.useState(!COLLAPSED_ROLES.includes(role));
  const label = t(ROLE_LABEL_KEY[role]);
  const findingsTitle = t("smartDiff.filesWithFindings", { count: filesWithFindings });

  return (
    <section style={gs.section}>
      <button
        type="button"
        style={gs.header}
        aria-expanded={open}
        aria-label={t(open ? "smartDiff.collapseGroup" : "smartDiff.expandGroup", { role: label })}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <span>{label}</span>
        {filesWithFindings > 0 && (
          <span style={gs.findingBadge} title={findingsTitle} aria-label={findingsTitle}>
            <span style={gs.dot} aria-hidden />
            {filesWithFindings}
          </span>
        )}
        <span style={gs.count}>{t("smartDiff.filesCount", { count: fileCount })}</span>
      </button>
      {open && <div style={gs.files}>{children}</div>}
    </section>
  );
}

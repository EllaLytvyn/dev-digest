/* GroupSection — one role group in the Smart Diff view: sticky collapsible header
   (role colour, label, hint, files-with-findings badge, file count, open/close all files) and its FileCards. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { Severity, SmartDiffRole } from "@devdigest/shared";
import { type BulkToggle, COLLAPSED_ROLES, ROLE_COLOR, ROLE_HINT_KEY, ROLE_LABEL_KEY } from "../constants";
import { chevronFor, s } from "../styles";
import { gs } from "./styles";

export function GroupSection({
  role,
  fileCount,
  filesWithFindings,
  severity,
  children,
}: {
  role: SmartDiffRole;
  fileCount: number;
  filesWithFindings: number;
  /** The most severe finding in the group — colours the badge. */
  severity: Severity;
  children: (bulk: BulkToggle | null) => React.ReactNode;
}) {
  const t = useTranslations("prReview");
  const [expanded, setExpanded] = React.useState(!COLLAPSED_ROLES.includes(role));
  const empty = fileCount === 0;
  const open = expanded && !empty;
  const [bulk, setBulk] = React.useState<BulkToggle | null>(null);
  const allOpen = open && bulk?.open === true;
  const toggleAll = () => {
    setBulk((b) => ({ open: !allOpen, version: (b?.version ?? 0) + 1 }));
    setExpanded(true);
  };
  const label = t(ROLE_LABEL_KEY[role]);
  const findingsTitle = t("smartDiff.filesWithFindings", { count: filesWithFindings });

  return (
    <section style={gs.section}>
      <div style={gs.header}>
        <button
          type="button"
          style={empty ? gs.toggleEmpty : gs.toggle}
          disabled={empty}
          aria-expanded={open}
          aria-label={t(open ? "smartDiff.collapseGroup" : "smartDiff.expandGroup", { role: label })}
          onClick={() => setExpanded((e) => !e)}
        >
          <Icon.ChevronRight size={13} style={{ ...chevronFor(open), ...(empty ? gs.chevronEmpty : null) }} />
          <span style={gs.swatch(ROLE_COLOR[role])} data-testid={`role-swatch-${role}`} aria-hidden />
          <span style={gs.label}>{label}</span>
          <span style={gs.hint}>{t(ROLE_HINT_KEY[role])}</span>
          {filesWithFindings > 0 && (
            <span style={gs.findingBadge(severity)} title={findingsTitle} aria-label={findingsTitle}>
              <span style={s.findingDot(severity)} aria-hidden />
              {filesWithFindings}
            </span>
          )}
          <span style={gs.count}>{t("smartDiff.filesCount", { count: fileCount })}</span>
        </button>
        {!empty && (
          <button
            type="button"
            style={gs.allButton}
            aria-label={t(allOpen ? "smartDiff.closeAllFiles" : "smartDiff.openAllFiles", { role: label })}
            title={t(allOpen ? "smartDiff.closeAllFiles" : "smartDiff.openAllFiles", { role: label })}
            onClick={toggleAll}
          >
            <Icon.ChevronsUpDown size={13} />
          </button>
        )}
      </div>
      {open && <div style={gs.files}>{children(bulk)}</div>}
    </section>
  );
}

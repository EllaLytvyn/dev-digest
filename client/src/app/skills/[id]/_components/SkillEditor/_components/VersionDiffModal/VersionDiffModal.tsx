/* VersionDiffModal — line diff of a past version's body against the current one
   (V2): added lines on --ok-bg, removed on --crit-bg, unchanged runs folded to
   ±3 lines of context. Lines are rendered as TEXT (React escapes them), never
   as markdown/HTML, so a body with <script> or javascript: stays inert. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import { collapseDiff, hasChanges, lineDiff } from "@/lib/skills";
import { s } from "./styles";

const SIGN = { add: "+", del: "−", same: " ", gap: "⋯" } as const;

export function VersionDiffModal({
  fromVersion,
  fromBody,
  toVersion,
  toBody,
  onClose,
}: {
  fromVersion: number;
  fromBody: string;
  toVersion: number;
  toBody: string;
  onClose: () => void;
}) {
  const t = useTranslations("skills");
  const lines = lineDiff(fromBody, toBody);
  const rows = collapseDiff(lines);
  return (
    <Modal
      width={820}
      title={t("diff.title", { from: fromVersion, to: toVersion })}
      subtitle={t("diff.subtitle")}
      onClose={onClose}
    >
      {hasChanges(lines) ? (
        <div style={s.body}>
          <div className="mono" style={s.lines}>
            {rows.map((r, i) => (
              <div key={i} style={s.row(r.kind)} data-kind={r.kind}>
                <span style={s.sign(r.kind)} aria-hidden="true">
                  {SIGN[r.kind]}
                </span>
                <span style={s.text}>{r.kind === "gap" ? t("diff.hidden", { count: r.count }) : r.text}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div style={s.identical}>{t("diff.identical")}</div>
      )}
    </Modal>
  );
}

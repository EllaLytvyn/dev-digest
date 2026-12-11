/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { commentTargetFor, type CommentThread, type DiffCommentApi, cs } from "../comments";
import { type Line } from "../helpers";
import { topSeverity, type DiffFindingApi } from "../findings";
import { s, lineRowFor, lineSignFor, findingLineFor, findingLabelFor, findingToggleFor } from "../styles";
import { FindingComment } from "../FindingComment";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  findings,
  findingApi,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  findings: FindingRecord[];
  findingApi?: DiffFindingApi;
}) {
  const t = useTranslations("prReview");
  const [hover, setHover] = React.useState(false);
  const [composing, setComposing] = React.useState(false);
  // Finding cards start closed: the line is marked, a click on it (or on one icon) opens them below.
  const [openIds, setOpenIds] = React.useState<string[]>([]);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const showAdd = hover && !!target && !composing;
  const marked = findingApi?.show ? findings : [];
  const top = marked.length > 0 ? topSeverity(marked) : null;
  const opened = marked.filter((f) => openIds.includes(f.id));
  const toggleAll = () => {
    if (window.getSelection()?.toString()) return; // the user is selecting code, not clicking
    setOpenIds(opened.length > 0 ? [] : marked.map((f) => f.id));
  };
  const toggleOne = (id: string) =>
    setOpenIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  return (
    <div
      style={cs.rowWrap}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        style={top ? { ...lineRowFor(ln.kind), ...findingLineFor(top) } : lineRowFor(ln.kind)}
        onClick={top ? toggleAll : undefined}
      >
        <span className="mono tnum" style={{ ...s.lineNo, position: "relative" }}>
          {showAdd && target && (
            <button
              type="button"
              title="Add a comment on this line"
              aria-label="Add a comment on this line"
              onClick={(e) => {
                e.stopPropagation();
                setComposing(true);
              }}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {top && (
          <span style={findingLabelFor(top)}>
            {t(`smartDiff.lineLabel.${top}`)}
          </span>
        )}
        {top && (
          <span style={s.findingToggles}>
            {marked.map((f) => {
              const isOpen = openIds.includes(f.id);
              const SevIcon = Icon[SEV[f.severity].icon];
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={`${t(`smartDiff.lineLabel.${f.severity}`)}: ${f.title}`}
                  title={f.title}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleOne(f.id);
                  }}
                  style={findingToggleFor(f.severity, isOpen)}
                >
                  <SevIcon size={12} />
                </button>
              );
            })}
          </span>
        )}
      </div>

      {findingApi &&
        opened.map((f) => <FindingComment key={f.id} f={f} api={findingApi} />)}

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}

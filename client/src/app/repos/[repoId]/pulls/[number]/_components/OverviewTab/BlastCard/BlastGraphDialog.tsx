"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import type { PrBlast } from "@devdigest/shared";
import { BlastGraph } from "./BlastGraph";
import { GRAPH_DIALOG_MARGIN, GRAPH_DIALOG_WIDTH } from "./constants";

interface BlastGraphDialogProps {
  blast: PrBlast;
  onClose: () => void;
}

const subscribe = (cb: () => void) => {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
};

/** As wide as the four columns, but never wider than the screen (the graph then scrolls inside). */
function useDialogWidth(): number {
  return React.useSyncExternalStore(
    subscribe,
    () => Math.min(GRAPH_DIALOG_WIDTH, window.innerWidth - GRAPH_DIALOG_MARGIN),
    () => GRAPH_DIALOG_WIDTH,
  );
}

/** The graph in a large window. Escape, the × button or a click outside closes it. */
export function BlastGraphDialog({ blast, onClose }: BlastGraphDialogProps) {
  const t = useTranslations("blast");
  const width = useDialogWidth();

  // Keyboard users land back on the button that opened the window. Read during the first
  // render: by the time effects run, the graph inside has already taken focus.
  const [opener] = React.useState(() => document.activeElement as HTMLElement | null);
  React.useEffect(() => () => opener?.focus(), [opener]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <Modal width={width} title={t("graph.title")} subtitle={t("graph.hint")} onClose={onClose}>
      <BlastGraph blast={blast} autoFocus />
    </Modal>
  );
}

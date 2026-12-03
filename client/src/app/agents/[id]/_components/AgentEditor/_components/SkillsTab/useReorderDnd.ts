/* useReorderDnd — native HTML5 drag-and-drop among linked rows (T3). The ≡
   handle is the drag source; linked rows are drop targets. Returns prop
   bags so the row stays presentational. */
"use client";

import React from "react";

export function useReorderDnd(onDrop: (draggedId: string, targetId: string) => void) {
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [overId, setOverId] = React.useState<string | null>(null);

  const reset = () => {
    setDragId(null);
    setOverId(null);
  };

  /** Spread onto the ≡ handle. */
  const handleProps = (id: string): React.HTMLAttributes<HTMLElement> & { draggable: true } => ({
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", id);
      // Drag the whole row, not just the handle glyph.
      const row = e.currentTarget.closest("li");
      if (row) e.dataTransfer.setDragImage(row, 16, 16);
      setDragId(id);
    },
    onDragEnd: reset,
  });

  /** Spread onto a linked row (drop target). */
  const rowProps = (id: string): React.HTMLAttributes<HTMLElement> => ({
    onDragOver: (e) => {
      if (dragId == null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (overId !== id) setOverId(id);
    },
    onDrop: (e) => {
      e.preventDefault();
      if (dragId != null && dragId !== id) onDrop(dragId, id);
      reset();
    },
  });

  return { dragId, overId, handleProps, rowProps };
}

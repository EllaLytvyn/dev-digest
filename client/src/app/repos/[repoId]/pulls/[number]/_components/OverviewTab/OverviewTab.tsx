"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { BlastCard } from "./BlastCard";
import { IntentCard } from "./IntentCard";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  prBody: string | null | undefined;
}

export function OverviewTab({ prId, prBody }: OverviewTabProps) {
  return (
    <>
      <div style={s.columns}>
        <IntentCard prId={prId} />
        <BlastCard prId={prId} />
      </div>
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}

"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { BlastCard } from "./BlastCard";
import { IntentCard } from "./IntentCard";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  repoId: string | null;
  repoFullName: string | null;
  prBody: string | null | undefined;
}

export function OverviewTab({ prId, repoId, repoFullName, prBody }: OverviewTabProps) {
  return (
    <>
      <div style={s.columns}>
        <IntentCard prId={prId} />
        <BlastCard prId={prId} repoId={repoId} repoFullName={repoFullName} />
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

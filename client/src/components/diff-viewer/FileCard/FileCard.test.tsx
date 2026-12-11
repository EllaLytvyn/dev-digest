import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import prReview from "../../../../messages/en/prReview.json";
import shell from "../../../../messages/en/shell.json";
import type { DiffFindingApi } from "../findings";
import { FileCard } from "./FileCard";

afterEach(cleanup);

const PATCH = ["@@ -8,3 +8,4 @@", " a", " b", " c", "+const KEY = 'sk_live';"].join("\n");
const FILE = { path: "src/config.ts", additions: 1, deletions: 0, patch: PATCH } as PrFile;

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A live Stripe key is committed in source.",
  suggestion: null,
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function api(overrides: Partial<DiffFindingApi> = {}, findings = [FINDING]): DiffFindingApi {
  return { findings, show: true, pendingId: null, onAction: vi.fn(), ...overrides };
}

function renderCard(props: Partial<React.ComponentProps<typeof FileCard>> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <FileCard file={FILE} {...props} />
    </NextIntlClientProvider>,
  );
}

describe("FileCard findings", () => {
  it("shows the finding under its line and forwards Accept", () => {
    const a = api();
    renderCard({ findings: a });
    expect(screen.getByText("blocker")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
    expect(screen.getByText(/live Stripe key/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /accept/i }));
    expect(a.onAction).toHaveBeenCalledWith(FINDING, "accept");
  });

  it("shows the header dot only when hasFindings", () => {
    renderCard({ hasFindings: true });
    expect(screen.getByRole("img", { name: /has review findings/i })).toBeInTheDocument();
    cleanup();
    renderCard();
    expect(screen.queryByRole("img", { name: /has review findings/i })).not.toBeInTheDocument();
  });

  it("lists a finding whose line is not in the patch in the outside-diff block", () => {
    renderCard({ findings: api({}, [{ ...FINDING, start_line: 999, end_line: 999 }]) });
    expect(screen.getByText("Findings outside the diff")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
  });

  it("hides the comment but keeps the line label when show is false", () => {
    renderCard({ findings: api({ show: false }) });
    expect(screen.queryByText("Hardcoded Stripe secret key")).not.toBeInTheDocument();
    expect(screen.getByText("blocker")).toBeInTheDocument();
  });
});

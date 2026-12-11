import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, SmartDiff } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import prReview from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";

const mutate = vi.fn();
const hooks = vi.hoisted(() => ({
  reviews: undefined as unknown,
  smartDiff: undefined as unknown,
}));

vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: [] }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  usePrReviews: () => ({ data: hooks.reviews }),
  useFindingAction: () => ({ mutate, isPending: false, variables: undefined }),
}));
vi.mock("@/lib/hooks/smart-diff", () => ({
  usePrSmartDiff: () => ({ data: hooks.smartDiff }),
}));

import { DiffTab } from "./DiffTab";

afterEach(() => {
  cleanup();
  mutate.mockClear();
});

const PATCH = ["@@ -8,3 +8,4 @@", " a", " b", " c", "+const KEY = 'sk_live';"].join("\n");
const pf = (path: string) => ({ path, additions: 1, deletions: 0, patch: PATCH }) as PrFile;
const FILES = [pf("README.md"), pf("src/config.ts")];

const sf = (path: string, lines: number[] = []) => ({ path, additions: 1, deletions: 0, finding_lines: lines });
const SD: SmartDiff = {
  groups: [
    { role: "core", files: [sf("src/config.ts", [11])] },
    { role: "tests", files: [] },
    { role: "wiring", files: [] },
    { role: "docs", files: [sf("README.md")] },
    { role: "boilerplate", files: [] },
  ],
  split_suggestion: { too_big: false, total_lines: 2, proposed_splits: [] },
};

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
const REVIEW = { id: "r1", agent_id: "a1", findings: [FINDING] };

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <DiffTab prId="pr1" filesCount={FILES.length} files={FILES} />
    </NextIntlClientProvider>,
  );
}

describe("DiffTab", () => {
  it("smart order shows role groups; original order drops them", () => {
    hooks.reviews = [];
    hooks.smartDiff = SD;
    renderTab();

    expect(screen.getByRole("button", { name: /^(expand|collapse) core/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^(expand|collapse) docs/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.queryByRole("button", { name: /^(expand|collapse) core/i })).not.toBeInTheDocument();
    const names = screen.getAllByText(/^(README\.md|src\/config\.ts)$/).map((e) => e.textContent);
    expect(names).toEqual(["README.md", "src/config.ts"]);
  });

  it("shows findings by default, hides on toggle, dismisses through the mutation", () => {
    hooks.reviews = [REVIEW];
    hooks.smartDiff = SD;
    renderTab();

    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(mutate).toHaveBeenCalledWith({ findingId: "f1", action: "dismiss", prId: "pr1" });

    fireEvent.click(screen.getByRole("button", { name: /^Hide comments/ }));
    expect(screen.queryByText("Hardcoded Stripe secret key")).not.toBeInTheDocument();
  });

  it("tells the user when no review has run yet", () => {
    hooks.reviews = [];
    hooks.smartDiff = SD;
    renderTab();
    expect(screen.getByText(/Review not run yet/)).toBeInTheDocument();
  });
});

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
  runs: [] as unknown[],
  comments: [] as unknown[],
}));

vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: hooks.comments }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  usePrReviews: () => ({ data: hooks.reviews }),
  usePrRuns: () => ({ data: hooks.runs }),
  useFindingAction: () => ({ mutate, isPending: false, variables: undefined }),
}));
vi.mock("@/lib/hooks/smart-diff", () => ({
  usePrSmartDiff: () => ({ data: hooks.smartDiff }),
}));

import { DiffTab } from "./DiffTab";

afterEach(() => {
  cleanup();
  mutate.mockClear();
  hooks.runs = [];
  hooks.comments = [];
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

function renderTab(files: PrFile[] = FILES) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <DiffTab prId="pr1" filesCount={files.length} files={files} />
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

  it("marks findings by default, opens one on click, hides on toggle, dismisses through the mutation", () => {
    hooks.reviews = [REVIEW];
    hooks.smartDiff = SD;
    renderTab();

    fireEvent.click(screen.getByText("blocker"));
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(mutate).toHaveBeenCalledWith({ findingId: "f1", action: "dismiss", prId: "pr1" });

    fireEvent.click(screen.getByRole("button", { name: "Hide findings (1)" }));
    expect(screen.queryByText("blocker")).not.toBeInTheDocument();
    expect(screen.queryByText("Hardcoded Stripe secret key")).not.toBeInTheDocument();
  });

  it("shows totals and the tokens of the reviews on screen, not of older ones", () => {
    hooks.reviews = [
      { ...REVIEW, run_id: "new" },
      { ...REVIEW, id: "r0", run_id: "old" },
    ];
    hooks.runs = [
      { run_id: "new", tokens_in: 100, tokens_out: 20 },
      { run_id: "old", tokens_in: 9000, tokens_out: 1 },
    ];
    hooks.smartDiff = SD;
    renderTab();
    expect(screen.getByText("0 new tokens")).toBeInTheDocument();
    expect(screen.getByText(/built on 120 from last review/)).toBeInTheDocument();
    expect(screen.getByText("+2")).toBeInTheDocument();
    expect(screen.queryByText(/This PR is large/)).not.toBeInTheDocument();
  });

  it("warns about a large PR", () => {
    hooks.reviews = [];
    hooks.smartDiff = SD;
    renderTab([{ ...pf("src/config.ts"), additions: 900, deletions: 100 }]);
    expect(screen.getByText("This PR is large (1000 changed lines)")).toBeInTheDocument();
  });

  it("without findings the toggle is about GitHub comments", () => {
    hooks.reviews = [];
    hooks.smartDiff = SD;
    hooks.comments = [{ id: 1, path: "src/config.ts", line: 11, side: "RIGHT", body: "hi", user: "u", created_at: "" }];
    renderTab();
    expect(screen.getByRole("button", { name: "Show comments (1)" })).toBeInTheDocument();
  });

  it("tells the user when no review has run yet", () => {
    hooks.reviews = [];
    hooks.smartDiff = SD;
    renderTab();
    expect(screen.getByText(/Review not run yet/)).toBeInTheDocument();
  });
});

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
  it("marks the line; a click on it opens the finding below, Accept is forwarded", () => {
    const a = api();
    renderCard({ findings: a });
    expect(screen.queryByText("Hardcoded Stripe secret key")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("blocker"));
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
    expect(screen.getByText(/live Stripe key/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /accept/i }));
    expect(a.onAction).toHaveBeenCalledWith(FINDING, "accept");

    fireEvent.click(screen.getByText("blocker"));
    expect(screen.queryByText("Hardcoded Stripe secret key")).not.toBeInTheDocument();
  });

  it("shows the header dot only when hasFindings", () => {
    renderCard({ hasFindings: true });
    expect(screen.getByRole("img", { name: /has review findings/i })).toBeInTheDocument();
    cleanup();
    renderCard();
    expect(screen.queryByRole("img", { name: /has review findings/i })).not.toBeInTheDocument();
  });

  it("counts the file's own findings per severity in its header", () => {
    const warning = { ...FINDING, id: "f2", severity: "WARNING" as const };
    const other = { ...FINDING, id: "f3", file: "src/other.ts" };
    renderCard({ hasFindings: true, findings: api({}, [warning, FINDING, { ...FINDING, id: "f4" }, other]) });
    expect(screen.getByTitle(/2 critical/i)).toHaveTextContent("2");
    expect(screen.getByTitle(/1 warning/i)).toHaveTextContent("1");
    expect(screen.getByRole("img", { name: /has review findings/i })).toHaveStyle({ background: "var(--crit)" });
  });

  it("lists a finding whose line is not in the patch in the outside-diff block", () => {
    renderCard({ findings: api({}, [{ ...FINDING, start_line: 999, end_line: 999 }]) });
    expect(screen.getByText("Findings outside the diff")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
  });

  it("leaves the diff clean when show is false", () => {
    renderCard({ findings: api({ show: false }) });
    expect(screen.queryByText("blocker")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^blocker: / })).not.toBeInTheDocument();
  });

  it("opens the findings of a line one by one through their icons", () => {
    const second = { ...FINDING, id: "f2", title: "Second finding", severity: "WARNING" as const };
    renderCard({ findings: api({}, [FINDING, second]) });
    const toggle = screen.getByRole("button", { name: "warning: Second finding" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Second finding")).toBeInTheDocument();
    expect(screen.queryByText("Hardcoded Stripe secret key")).not.toBeInTheDocument();
  });
});

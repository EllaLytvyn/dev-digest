import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import prReviewMessages from "../../../../messages/en/prReview.json";
import { FindingComment } from "./FindingComment";

afterEach(cleanup);

const finding = {
  id: "f1",
  severity: "WARNING",
  category: "bug",
  file: "src/a.ts",
  start_line: 3,
  end_line: 5,
  confidence: 0.72,
  title: "Unchecked input",
  rationale: "Rationale body text",
  suggestion: null,
  accepted_at: null,
  dismissed_at: null,
} as unknown as FindingRecord;

describe("FindingComment", () => {
  it("collapses the body on header click and expands it again", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages }}>
        <FindingComment f={finding} api={{ pendingId: null, onAction: vi.fn() } as never} />
      </NextIntlClientProvider>,
    );

    const header = screen.getByRole("button", { name: /collapse/i });
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Rationale body text")).toBeInTheDocument();

    expect(screen.getByText("src/a.ts:3-5")).toBeInTheDocument();
    expect(screen.getByText(/72%/)).toBeInTheDocument();

    fireEvent.click(header);
    expect(screen.queryByText("Rationale body text")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /expand/i })).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(screen.getByRole("button", { name: /expand/i }));
    expect(screen.getByText("Rationale body text")).toBeInTheDocument();
  });
});

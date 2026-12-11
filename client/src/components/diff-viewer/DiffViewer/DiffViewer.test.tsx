import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SmartDiff } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import prReview from "../../../../messages/en/prReview.json";
import shell from "../../../../messages/en/shell.json";
import { DiffViewer } from "./DiffViewer";

afterEach(cleanup);

const PATCH = ["@@ -1,1 +1,2 @@", " a", "+b"].join("\n");
const pf = (path: string) => ({ path, additions: 1, deletions: 0, patch: PATCH }) as PrFile;
const sf = (path: string, lines: number[] = []) => ({
  path,
  additions: 1,
  deletions: 0,
  finding_lines: lines,
});

const FILES = ["README.md", "pnpm-lock.yaml", "src/index.ts", "src/a.test.ts", "src/a.ts", "src/b.ts"].map(pf);

const SD: SmartDiff = {
  groups: [
    { role: "core", files: [sf("src/a.ts", [3, 4]), sf("src/b.ts")] },
    { role: "tests", files: [sf("src/a.test.ts")] },
    { role: "wiring", files: [sf("src/index.ts")] },
    { role: "docs", files: [sf("README.md")] },
    { role: "boilerplate", files: [sf("pnpm-lock.yaml")] },
  ],
  split_suggestion: { too_big: false, total_lines: 6, proposed_splits: [] },
};

function renderViewer(props: Partial<React.ComponentProps<typeof DiffViewer>> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <DiffViewer files={FILES} {...props} />
    </NextIntlClientProvider>,
  );
}

describe("DiffViewer", () => {
  it("smart order: groups in role order, docs/boilerplate collapsed, badge counts files", () => {
    renderViewer({ smartDiff: SD, order: "smart" });

    const headers = screen.getAllByRole("button", { name: /^(expand|collapse) /i });
    expect(headers).toHaveLength(5);
    const labels = ["Core", "Tests", "Wiring", "Docs", "Boilerplate"];
    headers.forEach((h, i) => expect(h.textContent).toContain(labels[i]!));
    expect(headers[0]!.textContent).toContain("2 files");

    // Two finding_lines in one file: badge shows 1 file, placed before the file count.
    const badge = screen.getByTitle("1 file with findings");
    expect(badge.textContent).toBe("1");
    expect(headers[0]!.textContent).toBe("Core12 files");

    expect(screen.getByText("src/a.ts")).toBeInTheDocument();
    expect(screen.queryByText("README.md")).not.toBeInTheDocument();
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Expand Boilerplate" }));
    expect(screen.getByText("pnpm-lock.yaml")).toBeInTheDocument();
  });

  it("original order (default): flat list in files order, no group headers", () => {
    renderViewer({ smartDiff: SD });

    expect(screen.queryByRole("button", { name: /^(expand|collapse) /i })).not.toBeInTheDocument();
    const els = FILES.map((f) => screen.getByText(f.path));
    for (let i = 1; i < els.length; i++) {
      expect(els[i - 1]!.compareDocumentPosition(els[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

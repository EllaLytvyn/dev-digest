import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import blast from "../../../../../../../../../messages/en/blast.json";
import { IndexNotice } from "./IndexNotice";

const h = vi.hoisted(() => ({ phase: "idle" }));
vi.mock("./useResyncIndex", () => ({ useResyncIndex: () => ({ phase: h.phase, start: vi.fn() }) }));

afterEach(cleanup);

describe("IndexNotice", () => {
  it.each([
    ["running", "Re-indexing…"],
    ["done", "Resync finished, but the index is still incomplete."],
    ["timeout", "The index did not update. Check that the repository is cloned."],
    ["notStarted", "Resync could not start."],
  ])("announces the resync result: %s", (phase, text) => {
    h.phase = phase;
    render(
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <IndexNotice reason="index_failed" repoId="r" prId="p" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent(text);
  });
});

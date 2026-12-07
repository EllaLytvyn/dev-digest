import { describe, it, expect, afterEach, beforeEach, vi, type MockInstance } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { SkillVersion } from "@devdigest/shared";
import { renderWithProviders, makeSkill, jsonResponse, messages } from "../../../../../_test/render";
import { VersionsTab } from "./VersionsTab";

const SKILL = makeSkill({ version: 3, body: "# Rule\nkeep\nnew line" });
const VERSIONS: SkillVersion[] = [
  { version: 3, body: SKILL.body, message: "Tightened scope rule", created_at: "2026-05-30T10:00:00Z" },
  { version: 2, body: "# Rule\nkeep\nold line\n<script>alert(1)</script>", message: null, created_at: "2026-05-09T10:00:00Z" },
  { version: 1, body: "# Rule", message: "Initial version", created_at: "2026-05-01T10:00:00Z" },
];

let fetchSpy: MockInstance<typeof fetch>;
let confirmSpy: MockInstance<typeof window.confirm>;
beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) =>
    String(url).endsWith("/restore") && init?.method === "POST"
      ? jsonResponse({ ...SKILL, version: 4, body: VERSIONS[1]!.body })
      : jsonResponse(VERSIONS),
  );
  confirmSpy = vi.spyOn(window, "confirm");
});
afterEach(() => {
  fetchSpy.mockRestore();
  confirmSpy.mockRestore();
  cleanup();
});

const row = (v: number) => screen.getByRole("listitem", { name: `v${v}` });

describe("VersionsTab", () => {
  it("lists versions with Current, diffs as text, and restores after confirm", async () => {
    renderWithProviders(<VersionsTab skill={SKILL} restoreBlocked={false} />);

    expect(await screen.findByText("3 versions")).toBeInTheDocument();
    expect(within(row(3)).getByText(messages.versions.current)).toBeInTheDocument();
    expect(within(row(3)).queryByRole("button")).not.toBeInTheDocument();
    expect(within(row(2)).getByText(messages.versions.noMessage)).toBeInTheDocument();
    expect(within(row(2)).getByText("2026-05-09")).toBeInTheDocument();

    // Diff v2 → current: removed/added lines, markup shown as plain text.
    fireEvent.click(within(row(2)).getByRole("button", { name: messages.versions.diff }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Diff v2 → v3 (current)")).toBeInTheDocument();
    expect(within(dialog).getByText("old line").closest("[data-kind]")).toHaveAttribute("data-kind", "del");
    expect(within(dialog).getByText("new line").closest("[data-kind]")).toHaveAttribute("data-kind", "add");
    expect(within(dialog).getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));

    // Cancelled confirm sends nothing; confirmed one POSTs the version.
    confirmSpy.mockReturnValueOnce(false);
    fireEvent.click(within(row(2)).getByRole("button", { name: messages.versions.restore }));
    expect(confirmSpy).toHaveBeenLastCalledWith(
      "Restore v2? This creates v4 with v2's body; nothing is deleted.",
    );
    expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith("/restore"))).toBe(false);

    confirmSpy.mockReturnValueOnce(true);
    fireEvent.click(within(row(2)).getByRole("button", { name: messages.versions.restore }));
    await waitFor(() => {
      const call = fetchSpy.mock.calls.find(([u]) => String(u).endsWith("/skills/sk1/restore"));
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ version: 2 });
    });
    expect(await screen.findByText("Restored v2 as v4")).toBeInTheDocument();
  });

  it("blocks Restore while Config has unsaved changes", async () => {
    renderWithProviders(<VersionsTab skill={SKILL} restoreBlocked />);
    await screen.findByText("3 versions");
    expect(within(row(1)).getByRole("button", { name: messages.versions.restore })).toBeDisabled();
    expect(within(row(1)).getByTitle(messages.versions.restoreBlocked)).toBeInTheDocument();
  });
});

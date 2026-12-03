import { describe, it, expect, afterEach, beforeEach, vi, type MockInstance } from "vitest";
import { screen, cleanup, within } from "@testing-library/react";
import type { SkillStats } from "@devdigest/shared";
import { renderWithProviders, jsonResponse, messages } from "../../../../../_test/render";
import { StatsTab } from "./StatsTab";

const NOTE =
  "Counted from runs in the last 30 days where this skill was in the prompt — correlation, not attribution.";

let fetchSpy: MockInstance<typeof fetch>;
beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, "fetch");
});
afterEach(() => {
  fetchSpy.mockRestore();
  cleanup();
});

const respond = (stats: SkillStats) => fetchSpy.mockResolvedValue(jsonResponse(stats));

describe("StatsTab", () => {
  it("shows tiles, agents with Open links and category counts without $", async () => {
    respond({
      window_days: 30,
      agents: [
        { id: "ag1", name: "Security Reviewer" },
        { id: "ag2", name: "Custom Mentor" },
      ],
      pull_rate: 0.71,
      accept_rate: 0.74,
      findings: 96,
      findings_by_category: { security: 52, bug: 20, perf: 16, style: 8, test: 0 },
    });
    renderWithProviders(<StatsTab skillId="sk1" />);

    expect(await screen.findByText("2 agents")).toBeInTheDocument();
    expect(String(fetchSpy.mock.calls[0]![0])).toContain("/skills/sk1/stats");
    expect(screen.getByText("71%")).toBeInTheDocument();
    expect(screen.getByText("74%")).toBeInTheDocument();
    expect(screen.getByText("96")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Security Reviewer" })).toHaveAttribute(
      "href",
      "/agents/ag1?tab=skills",
    );

    const legend = screen.getByRole("list");
    expect(within(legend).getByText("security").nextSibling).toHaveTextContent(/^52$/);
    expect(within(legend).queryByText("test")).not.toBeInTheDocument(); // zero → hidden
    expect(document.body.textContent).not.toContain("$");
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("renders null rates as — with a reason and an empty state without runs", async () => {
    respond({
      window_days: 30,
      agents: [],
      pull_rate: null,
      accept_rate: null,
      findings: 0,
      findings_by_category: { security: 0, bug: 0, perf: 0, style: 0, test: 0 },
    });
    renderWithProviders(<StatsTab skillId="sk1" />);

    expect(await screen.findByText(messages.stats.noRuns)).toBeInTheDocument();
    expect(screen.getAllByText("—")).toHaveLength(2);
    expect(screen.getByText(messages.stats.noDecided)).toBeInTheDocument();
    expect(screen.getByText(messages.stats.notLinked)).toBeInTheDocument();
    expect(screen.getByText("No findings in the last 30 days")).toBeInTheDocument();
    expect(screen.queryByText("0%")).not.toBeInTheDocument();
  });
});

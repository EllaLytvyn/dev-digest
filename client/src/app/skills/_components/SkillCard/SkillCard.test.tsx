import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import { renderWithProviders, makeSkill } from "../../_test/render";
import { SkillCard } from "./SkillCard";

afterEach(cleanup);

describe("SkillCard", () => {
  it("shows type, source, version and usage; the toggle and delete don't open the skill", () => {
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    const onDelete = vi.fn();
    renderWithProviders(<SkillCard skill={makeSkill()} onOpen={onOpen} onToggle={onToggle} onDelete={onDelete} />);

    expect(screen.getByText("pr-quality-rubric")).toBeInTheDocument();
    expect(screen.getByText("rubric")).toBeInTheDocument();
    expect(screen.getByText("Manual · v5")).toBeInTheDocument();
    expect(screen.getByText("3 agents")).toBeInTheDocument();
    expect(screen.getByText("71% pull freq")).toBeInTheDocument();
    expect(screen.getByText("74% accept")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "Enable pr-quality-rubric" }));
    expect(onToggle).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete pr-quality-rubric" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("pr-quality-rubric"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("renders missing stats as a dash, never 0%, and labels imported skills", () => {
    renderWithProviders(
      <SkillCard
        skill={makeSkill({ source: "imported_file", enabled: false, agent_count: 1, pull_rate: null, accept_rate: null })}
      />,
    );
    expect(screen.getByText("1 agent")).toBeInTheDocument();
    expect(screen.getByText("— pull freq")).toBeInTheDocument();
    expect(screen.getByText("— accept")).toBeInTheDocument();
    expect(screen.getByText("Imported · v5")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});

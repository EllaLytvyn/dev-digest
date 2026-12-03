import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import { renderWithProviders, makeSkill } from "../../_test/render";
import { SkillCard } from "./SkillCard";

afterEach(cleanup);

describe("SkillCard", () => {
  it("shows type, source and usage footer; the toggle flips enabled without opening the skill", () => {
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    renderWithProviders(<SkillCard skill={makeSkill()} onOpen={onOpen} onToggle={onToggle} />);

    expect(screen.getByText("pr-quality-rubric")).toBeInTheDocument();
    expect(screen.getByText("rubric")).toBeInTheDocument();
    expect(screen.getByText("Manual")).toBeInTheDocument();
    expect(screen.getByText("3 agents")).toBeInTheDocument();
    expect(screen.getByText("71% pull")).toBeInTheDocument();
    expect(screen.getByText("74% accept")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "Enable pr-quality-rubric" }));
    expect(onToggle).toHaveBeenCalledWith(false);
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
    expect(screen.getByText("— pull")).toBeInTheDocument();
    expect(screen.getByText("— accept")).toBeInTheDocument();
    expect(screen.getByText("Imported")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { Checkbox } from "./Checkbox";

afterEach(cleanup);

describe("Checkbox", () => {
  it("toggles from the box and from its label; the tick never takes the click (Safari would toggle twice)", () => {
    const onChange = vi.fn();
    render(<Checkbox checked onChange={onChange} label="Rule A" />);
    const box = screen.getByRole("checkbox", { name: "Rule A" });
    fireEvent.click(box);
    fireEvent.click(screen.getByText("Rule A"));
    expect(onChange.mock.calls).toEqual([[false], [false]]);
    expect(box.querySelector("svg")).toHaveStyle({ pointerEvents: "none" });
  });
});

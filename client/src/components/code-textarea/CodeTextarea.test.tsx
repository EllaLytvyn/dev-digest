import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { CodeTextarea } from "./CodeTextarea";

afterEach(cleanup);

describe("CodeTextarea", () => {
  it("numbers every line, reports edits and keeps the gutter scrolled with the text", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CodeTextarea value={"# Rule\n\nFlag it."} onChange={onChange} aria-label="Body" header="rule.md" />,
    );
    const gutter = screen.getByTestId("code-gutter");
    expect(gutter.textContent).toBe("1\n2\n3");
    expect(screen.getByText("rule.md")).toBeInTheDocument();

    const area = screen.getByRole("textbox", { name: "Body" });
    fireEvent.change(area, { target: { value: "# Rule\n\nFlag it.\nMore" } });
    expect(onChange).toHaveBeenCalledWith("# Rule\n\nFlag it.\nMore");

    rerender(<CodeTextarea value={"a\nb\nc\nd"} onChange={onChange} aria-label="Body" />);
    expect(gutter.textContent).toBe("1\n2\n3\n4");

    area.scrollTop = 60;
    fireEvent.scroll(area);
    expect(gutter.scrollTop).toBe(60);
  });
});

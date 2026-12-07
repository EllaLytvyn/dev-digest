import { describe, it, expect, afterEach } from "vitest";
import { screen, cleanup } from "@testing-library/react";
import { renderWithProviders, makeSkill, messages } from "../../../../../_test/render";
import { PreviewTab } from "./PreviewTab";

afterEach(cleanup);

describe("PreviewTab", () => {
  it("renders the saved body as a document, inertly", () => {
    renderWithProviders(
      <PreviewTab
        skill={makeSkill({
          name: "edge-cases",
          description: "Flag happy-path-only tests.",
          body: "# Rule\nCheck 0, 1 and max.\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1)) ![p](https://evil.test/p.png)",
          enabled: false,
        })}
      />,
    );
    expect(screen.getByText(messages.preview.subtitle)).toBeInTheDocument();
    expect(document.querySelector(".dd-md-doc")).not.toBeNull();
    expect(screen.queryByRole("heading", { name: "edge-cases" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Rule" })).toBeInTheDocument();
    expect(screen.getByText(messages.preview.footnote)).toBeInTheDocument();
    expect(screen.getByText(messages.preview.disabledNote)).toBeInTheDocument();
    // AC-C13: no script element, no javascript: href, images never loaded.
    expect(document.querySelector("script")).toBeNull();
    expect(screen.getByText("x").closest("a")?.getAttribute("href") ?? "").not.toMatch(/javascript:/i);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

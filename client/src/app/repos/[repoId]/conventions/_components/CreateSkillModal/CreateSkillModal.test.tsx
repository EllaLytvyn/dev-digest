import { describe, it, expect, afterEach, beforeEach, vi, type MockInstance } from "vitest";
import { screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { jsonResponse, makeCandidate, messages, renderWithProviders } from "../../_test/render";
import { CreateSkillModal } from "./CreateSkillModal";
import { freeName, isSlug, retitle } from "./helpers";

const A = makeCandidate({ id: "a", rule: "Rule A", accepted: true });
const B = makeCandidate({ id: "b", rule: "Rule B", accepted: true });
const m = messages.modal;

let existing: { name: string }[];
let fetchSpy: MockInstance<typeof fetch>;
let confirmSpy: MockInstance<typeof window.confirm>;
const onClose = vi.fn();
const onCreated = vi.fn();

beforeEach(() => {
  existing = [];
  onClose.mockReset();
  onCreated.mockReset();
  confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (String(input).endsWith("/skill-draft")) {
      const { ids } = JSON.parse(String(init!.body)) as { ids: string[] };
      return jsonResponse({
        name: "repo-conventions",
        description: `${ids.length} house conventions`,
        body: `# repo-conventions\n\n${ids.map((id) => `Rule ${id.toUpperCase()}`).join("\n")}`,
        evidence_files: ["src/load.js"],
        ids,
      });
    }
    if (init?.method === "POST") return jsonResponse({ id: "s1", ...JSON.parse(String(init.body)) }, 201);
    return jsonResponse(existing);
  });
});
afterEach(() => {
  fetchSpy.mockRestore();
  confirmSpy.mockRestore();
  cleanup();
});

const show = async () => {
  renderWithProviders(
    <CreateSkillModal repoId="r1" repoFullName="burnjohn/quick-blog" accepted={[A, B]} onClose={onClose} onCreated={onCreated} />,
  );
  await waitFor(() => expect(screen.getByLabelText(m.bodyLabel)).toHaveValue("# repo-conventions\n\nRule A\nRule B"));
};
const posted = () => fetchSpy.mock.calls.filter(([url, init]) => String(url).endsWith("/skills") && init?.method === "POST");
const create = () => screen.getByRole("button", { name: m.create });
const field = (label: string) => screen.getByLabelText(label);
const change = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

describe("CreateSkillModal", () => {
  it("shows the merged draft and saves the edited skill as convention + extracted, off by default", async () => {
    await show();
    expect(screen.getByText("2 accepted conventions")).toBeInTheDocument();
    expect(field(m.name)).toHaveValue("repo-conventions");
    expect(field(m.description)).toHaveValue("2 house conventions");
    expect(screen.getByRole("combobox")).toHaveValue("convention");
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(m.savedAs)).toBeInTheDocument();

    change(m.name, "blog-rules");
    expect(field(m.bodyLabel)).toHaveValue("# blog-rules\n\nRule A\nRule B");
    change(m.description, "Flag broken blog rules");
    change(m.bodyLabel, "# blog-rules\n\nMy rule");
    fireEvent.click(create());
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(JSON.parse(String(posted()[0]![1]!.body))).toEqual({
      name: "blog-rules",
      description: "Flag broken blog rules",
      type: "convention",
      body: "# blog-rules\n\nMy rule",
      source: "extracted",
      enabled: false,
      evidence_files: ["src/load.js"],
    });
  });

  it("Cancel saves nothing; with edits it asks first", async () => {
    await show();
    change(m.description, "x");
    fireEvent.click(screen.getByRole("button", { name: m.cancel }));
    expect(confirmSpy).toHaveBeenCalledWith(m.discardConfirm);
    expect(onClose).not.toHaveBeenCalled();
    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: m.cancel }));
    expect(onClose).toHaveBeenCalled();
    expect(posted()).toHaveLength(0);
  });

  it("unticking a rule rebuilds the text, and asks before losing edits", async () => {
    await show();
    change(m.bodyLabel, "my text");
    fireEvent.click(screen.getByRole("checkbox", { name: "Rule B" }));
    expect(confirmSpy).toHaveBeenCalledWith(m.rebuildConfirm);
    expect(field(m.bodyLabel)).toHaveValue("my text");

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Rule B" }));
    await waitFor(() => expect(field(m.bodyLabel)).toHaveValue("# repo-conventions\n\nRule A"));
    expect(create()).toBeEnabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Rule A" }));
    await waitFor(() => expect(create()).toBeDisabled());
  });

  it("needs a slug name and a description; a taken name gets a suffix", async () => {
    existing = [{ name: "repo-conventions" }];
    renderWithProviders(
      <CreateSkillModal repoId="r1" repoFullName="o/r" accepted={[A]} onClose={onClose} onCreated={onCreated} />,
    );
    await waitFor(() => expect(field(m.name)).toHaveValue("repo-conventions-2"));
    await waitFor(() => expect(field(m.bodyLabel)).toHaveValue("# repo-conventions-2\n\nRule A"));
    expect(create()).toBeEnabled();
    change(m.name, "Bad Name");
    expect(screen.getByText(m.nameInvalid)).toBeInTheDocument();
    expect(create()).toBeDisabled();
    change(m.name, "repo-conventions");
    expect(screen.getByText(m.nameTaken)).toBeInTheDocument();
    change(m.description, "  ");
    expect(create()).toBeDisabled();
  });

  it("helpers", () => {
    expect(["a", "a-1", "repo-conventions"].every(isSlug)).toBe(true);
    expect(["", "A", "a b", "-a", "a-", "a--b", "правила"].some(isSlug)).toBe(false);
    expect(freeName("x", ["x", "x-2"])).toBe("x-3");
    expect(retitle("# a\n\nb", "a", "c")).toBe("# c\n\nb");
    expect(retitle("# abc\n\nb", "a", "c")).toBe("# abc\n\nb");
  });
});

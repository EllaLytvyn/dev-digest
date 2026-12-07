import { describe, it, expect, afterEach, beforeEach, vi, type MockInstance } from "vitest";
import { screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { SkillImportPreview } from "@devdigest/shared";
import { renderWithProviders, makeSkill, jsonResponse, messages } from "../../_test/render";
import { ImportSkillModal } from "./ImportSkillModal";

const PREVIEW: SkillImportPreview = {
  name: "edge-cases",
  description: "",
  type: "rubric",
  body: "# Edge cases\n\n<script>alert(1)</script>\n\n![x](https://evil.test/p.png)",
  core_file: "edge-cases/SKILL.md",
  ignored_files: ["scripts/run.sh", "helper.py"],
  warnings: ['No "description" in frontmatter — write one before saving.'],
};

let fetchSpy: MockInstance<typeof fetch>;
beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, "fetch");
});
afterEach(() => {
  fetchSpy.mockRestore();
  cleanup();
});

const chooseFile = (file: File) =>
  fireEvent.change(screen.getByLabelText(messages.import.fileLabel), { target: { files: [file] } });

const calls = (path: string) => fetchSpy.mock.calls.filter(([url]) => String(url).endsWith(path));

describe("ImportSkillModal", () => {
  it("previews an upload, then saves it only via 'Save as disabled skill' with source imported_file", async () => {
    fetchSpy.mockImplementation(async (url) =>
      String(url).endsWith("/skills/import/preview")
        ? jsonResponse(PREVIEW)
        : jsonResponse(makeSkill({ id: "new1", name: "edge-cases", source: "imported_file", enabled: false }), 201),
    );
    const onImported = vi.fn();
    renderWithProviders(<ImportSkillModal onClose={vi.fn()} onImported={onImported} />);

    expect(screen.getByText(messages.import.warning)).toBeInTheDocument();
    chooseFile(new File(["zip-bytes"], "edge-cases.zip", { type: "application/zip" }));

    // Step 2: core file, warning, ignored files; body rendered inertly.
    expect(await screen.findByText("edge-cases/SKILL.md")).toBeInTheDocument();
    const [, init] = calls("/skills/import/preview")[0]!;
    expect(JSON.parse(String(init!.body))).toMatchObject({ filename: "edge-cases.zip", content_base64: expect.any(String) });
    expect(screen.getByText(PREVIEW.warnings[0]!)).toBeInTheDocument();
    expect(screen.getByText("scripts/run.sh, helper.py")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    expect(screen.getByTestId("md-image-placeholder")).toBeInTheDocument();
    expect(calls("/skills")).toHaveLength(0);

    // Description is required before saving.
    const save = screen.getByRole("button", { name: messages.import.save });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(messages.import.description), {
      target: { value: "Flag happy-path-only tests." },
    });
    fireEvent.click(save);

    await waitFor(() => expect(onImported).toHaveBeenCalledWith(expect.objectContaining({ id: "new1" })));
    const [, createInit] = calls("/skills")[0]!;
    expect(createInit!.method).toBe("POST");
    expect(JSON.parse(String(createInit!.body))).toEqual({
      name: "edge-cases",
      description: "Flag happy-path-only tests.",
      type: "rubric",
      body: PREVIEW.body,
      source: "imported_file",
      version_message: "Imported from edge-cases.zip",
    });
  });

  it("rejects files over 1 MB on the client and shows a server 422 on step 1", async () => {
    fetchSpy.mockResolvedValue(
      jsonResponse({ error: { code: "unprocessable", message: "Unsupported file type" } }, 422),
    );
    renderWithProviders(<ImportSkillModal onClose={vi.fn()} onImported={vi.fn()} />);

    chooseFile(new File([new Uint8Array(1024 * 1024 + 1)], "huge.md"));
    expect(await screen.findByRole("alert")).toHaveTextContent('"huge.md" is larger than 1 MB.');
    expect(fetchSpy).not.toHaveBeenCalled();

    chooseFile(new File(["MZ"], "tool.exe"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Unsupported file type"));
    expect(screen.getByRole("button", { name: messages.import.choose })).toBeInTheDocument();
  });

  it("Back and close never create a skill", async () => {
    fetchSpy.mockResolvedValue(jsonResponse({ ...PREVIEW, description: "d" }));
    const onClose = vi.fn();
    renderWithProviders(<ImportSkillModal onClose={onClose} onImported={vi.fn()} />);

    chooseFile(new File(["# x"], "x.md"));
    fireEvent.click(await screen.findByRole("button", { name: messages.import.back }));
    expect(screen.getByRole("button", { name: messages.import.choose })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
    expect(calls("/skills")).toHaveLength(0);
  });
});

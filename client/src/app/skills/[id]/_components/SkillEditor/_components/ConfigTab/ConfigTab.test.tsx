import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { jsonResponse, makeSkill, renderWithProviders } from "../../../../../_test/render";
import { ConfigTab } from "./ConfigTab";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const body = () => screen.getByLabelText("Skill body (Markdown)");
const button = (name: string) => screen.getByRole("button", { name });
const sent = () => {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return { url, method: init.method, json: JSON.parse(String(init.body)) as Record<string, unknown> };
};

describe("ConfigTab", () => {
  it("marks an edited body unsaved with an approximate token count; Discard restores it", () => {
    const onDirty = vi.fn();
    renderWithProviders(<ConfigTab skill={makeSkill()} onDirtyChange={onDirty} />);
    expect(screen.getByText("166 tokens")).toBeInTheDocument();
    expect(button("Save")).toBeDisabled();

    fireEvent.change(body(), { target: { value: "12345678" } });
    expect(screen.getByText("unsaved")).toBeInTheDocument();
    expect(screen.getByText("~2 tokens")).toBeInTheDocument();
    expect(onDirty).toHaveBeenLastCalledWith(true);

    fireEvent.click(button("Discard"));
    expect(screen.queryByText("unsaved")).not.toBeInTheDocument();
    expect(screen.getByText("166 tokens")).toBeInTheDocument();
    expect(onDirty).toHaveBeenLastCalledWith(false);
  });

  it("Save sends only the changed fields and the version message", async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeSkill({ body: "new body", version: 6 })));
    renderWithProviders(<ConfigTab skill={makeSkill()} onDirtyChange={() => {}} />);
    fireEvent.change(body(), { target: { value: "new body" } });
    fireEvent.change(screen.getByLabelText("Version message (optional)"), { target: { value: "Shorter" } });
    fireEvent.click(button("Save"));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const req = sent();
    expect(req.url).toContain("/skills/sk1");
    expect(req.method).toBe("PUT");
    expect(req.json).toEqual({ body: "new body", version_message: "Shorter" });
    expect(await screen.findByText("Saved v6")).toBeInTheDocument();
  });

  it("saves a version message on its own", async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeSkill({ version: 6 })));
    const onDirty = vi.fn();
    renderWithProviders(<ConfigTab skill={makeSkill()} onDirtyChange={onDirty} />);
    const field = screen.getByLabelText("Version message (optional)");
    fireEvent.change(field, { target: { value: "   " } });
    expect(button("Save")).toBeDisabled();

    fireEvent.change(field, { target: { value: "test_message" } });
    expect(onDirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sent().json).toEqual({ version_message: "test_message" });
    expect(await screen.findByText("Saved v6")).toBeInTheDocument();
    expect(field).toHaveValue("");
  });

  it("cannot save without a description, and explains how to write one", () => {
    renderWithProviders(<ConfigTab skill={makeSkill()} onDirtyChange={() => {}} />);
    expect(screen.getByText(/Write it as a directive/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "  " } });
    expect(button("Save")).toBeDisabled();
  });

  it("warns about an imported skill that is still disabled", () => {
    renderWithProviders(
      <ConfigTab skill={makeSkill({ source: "imported_file", enabled: false })} onDirtyChange={() => {}} />,
    );
    expect(screen.getByText(/read the body before enabling/)).toBeInTheDocument();
  });

  it("creates a manual skill and opens it", async () => {
    fetchMock.mockResolvedValue(jsonResponse(makeSkill({ id: "new1", name: "edge-cases" }), 201));
    renderWithProviders(<ConfigTab skill={null} onDirtyChange={() => {}} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "edge-cases" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Flag happy-path-only tests." } });
    fireEvent.change(body(), { target: { value: "# Rule" } });
    fireEvent.click(button("Create skill"));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/skills/new1?tab=config"));
    expect(sent().json).toEqual({
      name: "edge-cases",
      description: "Flag happy-path-only tests.",
      type: "custom",
      body: "# Rule",
      source: "manual",
    });
  });
});

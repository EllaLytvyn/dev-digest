import { describe, it, expect, afterEach, beforeEach, vi, type MockInstance } from "vitest";
import { screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { renderWithProviders, makeSkill, jsonResponse } from "../../_test/render";
import { SkillsList } from "./SkillsList";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

let fetchSpy: MockInstance<typeof fetch>;
let confirmSpy: MockInstance<typeof window.confirm>;
beforeEach(() => {
  push.mockReset();
  confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) =>
    jsonResponse(init?.method === "DELETE" ? { ok: true } : [makeSkill()]),
  );
});
afterEach(() => {
  fetchSpy.mockRestore();
  confirmSpy.mockRestore();
  cleanup();
});

const deletes = () => fetchSpy.mock.calls.filter(([, init]) => init?.method === "DELETE");

describe("SkillsList", () => {
  it("the card's delete asks first, then deletes and leaves the open skill", async () => {
    const navigate = vi.fn();
    renderWithProviders(<SkillsList activeId="sk1" tab="config" navigate={navigate} />);
    const button = await screen.findByRole("button", { name: "Delete pr-quality-rubric" });

    fireEvent.click(button);
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining("linked to 3 agents"));
    expect(deletes()).toHaveLength(0);

    confirmSpy.mockReturnValue(true);
    fireEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/skills"));
    expect(String(deletes()[0]![0])).toMatch(/\/skills\/sk1$/);
    expect(navigate).not.toHaveBeenCalled();
  });
});

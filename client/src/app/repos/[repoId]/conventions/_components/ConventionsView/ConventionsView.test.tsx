import { describe, it, expect, afterEach, beforeEach, vi, type MockInstance } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { ConventionCandidate, ConventionPatch, ConventionsView as View } from "@devdigest/shared";
import { jsonResponse, makeCandidate, messages, renderWithProviders } from "../../_test/render";
import { ConventionsView } from "./ConventionsView";
import { ago } from "./helpers";

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "r1", full_name: "burnjohn/quick-blog", default_branch: "main" } }),
  useRepoNotFound: () => false,
}));

const SCAN = { scanned_at: new Date(Date.now() - 19 * 60_000).toISOString(), sample_files: 12 };
let state: View;
let patches: { id: string; patch: ConventionPatch }[];
let onExtract: () => Response | Promise<Response>;
let refuse: string | null;
let fetchSpy: MockInstance<typeof fetch>;

beforeEach(() => {
  patches = [];
  refuse = null;
  state = {
    scan: SCAN,
    candidates: [
      makeCandidate(),
      makeCandidate({ id: "c2", rule: "HTTP goes through axios", confidence: 0.9, evidence_start_line: 25, evidence_end_line: 25 }),
    ],
  };
  onExtract = () => jsonResponse({ ...state, dropped: 0 });
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/conventions/extract")) return onExtract();
    if (init?.method === "PATCH") {
      const id = url.split("/").pop()!;
      const patch = JSON.parse(String(init.body)) as ConventionPatch;
      if (refuse) return jsonResponse({ error: { code: "validation_error", message: refuse } }, 422);
      patches.push({ id, patch });
      const apply = (c: ConventionCandidate): ConventionCandidate => ({
        ...c,
        ...(patch.rule ? { rule: patch.rule } : {}),
        ...(patch.evidence_snippet ? { evidence_snippet: patch.evidence_snippet } : {}),
        ...(patch.decision ? { accepted: patch.decision === "accepted", rejected: patch.decision === "rejected" } : {}),
      });
      state = { ...state, candidates: state.candidates.map((c) => (c.id === id ? apply(c) : c)) };
      return jsonResponse(state.candidates.find((c) => c.id === id));
    }
    return jsonResponse(state);
  });
});
afterEach(() => {
  fetchSpy.mockRestore();
  cleanup();
});

const show = () => renderWithProviders(<ConventionsView repoId="r1" />);
const card = (name: string) => screen.findByRole("article", { name });
const button = (name: string) => screen.getByRole("button", { name });

describe("ConventionsView", () => {
  it("never scanned: empty state without Re-scan; Run extraction shows the list", async () => {
    const found = state;
    state = { scan: null, candidates: [] };
    onExtract = () => jsonResponse({ ...found, dropped: 2 });
    show();
    expect(await screen.findByText(messages.page.empty.title)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: messages.page.rescan })).toBeNull();
    expect(screen.queryByRole("button", { name: messages.page.createSkill })).toBeNull();

    fireEvent.click(button(messages.page.empty.cta));
    expect(await card("Errors are shown with toast")).toBeInTheDocument();
    expect(screen.getByText("Detected from 12 sample files · last scan 19m ago")).toBeInTheDocument();
    expect(screen.getByText(/2 suggestions were dropped/)).toBeInTheDocument();
  });

  it("shows rule, evidence that opens GitHub at the scanned commit, and confidence", async () => {
    show();
    const first = within(await card("Errors are shown with toast"));
    const links = first.getAllByRole("link");
    expect(links[0]).toHaveTextContent("src/load.js:33-36");
    expect(links).toHaveLength(1); // the code itself is for editing, not a link
    expect(links[0]).toHaveAttribute("href", "https://github.com/burnjohn/quick-blog/blob/abc123/src/load.js#L33-L36");
    expect(first.getByText("60%")).toBeInTheDocument();
    expect(within(await card("HTTP goes through axios")).getByText("src/load.js:25")).toBeInTheDocument();
  });

  it("accept, reject, take back, deselect all — and Create skill needs an accepted one", async () => {
    show();
    const first = within(await card("Errors are shown with toast"));
    const second = within(await card("HTTP goes through axios"));
    expect(button(messages.page.createSkill)).toBeDisabled();

    fireEvent.click(first.getByRole("button", { name: "Accept" }));
    expect(await first.findByRole("button", { name: "Accepted" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("1 of 2 accepted")).toBeInTheDocument();
    await waitFor(() => expect(button(messages.page.createSkill)).toBeEnabled());

    fireEvent.click(second.getByRole("button", { name: "Reject" }));
    expect(await second.findByText("Rejected")).toBeInTheDocument();
    fireEvent.click(second.getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(second.queryByText("Rejected")).toBeNull());

    fireEvent.click(button(messages.page.deselectAll));
    expect(await screen.findByText("0 of 2 accepted")).toBeInTheDocument();
    await waitFor(() => expect(patches.map((p) => p.patch.decision)).toEqual(["accepted", "rejected", "pending", "pending"]));
  });

  it("quick clicks are sent in order and the last one wins", async () => {
    show();
    const first = within(await card("Errors are shown with toast"));
    fireEvent.click(first.getByRole("button", { name: "Accept" }));
    await first.findByRole("button", { name: "Accepted" });
    fireEvent.click(first.getByRole("button", { name: "Reject" }));
    expect(await first.findByText("Rejected")).toBeInTheDocument();
    await waitFor(() => expect(patches.map((p) => p.patch.decision)).toEqual(["accepted", "rejected"]));
    expect(first.getByText("Rejected")).toBeInTheDocument();
    expect(first.queryByRole("button", { name: "Accepted" })).toBeNull();
  });

  it("edits a rule; an empty one can't be saved; Escape cancels", async () => {
    show();
    const first = within(await card("Errors are shown with toast"));
    fireEvent.click(first.getByRole("button", { name: messages.card.edit }));
    const box = first.getByLabelText(messages.card.ruleLabel);
    fireEvent.change(box, { target: { value: "   " } });
    expect(first.getByRole("button", { name: messages.card.save })).toBeDisabled();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(first.getByText("Errors are shown with toast")).toBeInTheDocument();

    fireEvent.click(first.getByRole("button", { name: messages.card.edit }));
    fireEvent.change(first.getByLabelText(messages.card.ruleLabel), { target: { value: "Show a toast" } });
    fireEvent.click(first.getByRole("button", { name: messages.card.save }));
    expect(await card("Show a toast")).toBeInTheDocument();
    expect(patches).toEqual([{ id: "c1", patch: { rule: "Show a toast" } }]);
  });

  it("a click on the rule or on the code edits it in place; refused code keeps the editor open with the reason", async () => {
    show();
    const first = within(await card("Errors are shown with toast"));
    fireEvent.click(first.getByText("Errors are shown with toast"));
    fireEvent.keyDown(first.getByLabelText(messages.card.ruleLabel), { key: "Escape" });

    fireEvent.click(first.getByText("toast.error(MESSAGES.FETCH);"));
    const box = first.getByLabelText(messages.card.codeLabel);
    refuse = "This code is not in src/load.js.";
    fireEvent.change(box, { target: { value: "invented()" } });
    fireEvent.click(first.getByRole("button", { name: messages.card.save }));
    expect(await first.findByRole("alert")).toHaveTextContent(refuse);
    expect(first.getByLabelText(messages.card.codeLabel)).toHaveValue("invented()");

    refuse = null;
    fireEvent.change(box, { target: { value: "toast.error(MESSAGES" } });
    fireEvent.click(first.getByRole("button", { name: messages.card.save }));
    await waitFor(() => expect(first.queryByLabelText(messages.card.codeLabel)).toBeNull());
    expect(await first.findByText("toast.error(MESSAGES")).toBeInTheDocument();
    expect(patches).toEqual([{ id: "c1", patch: { evidence_snippet: "toast.error(MESSAGES" } }]);
  });

  it("a failed scan says why, keeps the list and can be retried", async () => {
    onExtract = () => jsonResponse({ error: { code: "x", message: "Repo is not cloned yet" } }, 422);
    show();
    await card("Errors are shown with toast");
    fireEvent.click(button(messages.page.rescan));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Extraction failed. Repo is not cloned yet");
    expect(screen.getAllByRole("article")).toHaveLength(2);

    onExtract = () => jsonResponse({ ...state, dropped: 0 });
    fireEvent.click(within(alert).getByRole("button", { name: messages.page.retry }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("a scan that found nothing is not the never-scanned state", async () => {
    state = { scan: SCAN, candidates: [] };
    show();
    expect(await screen.findByText(messages.page.nothingFound.title)).toBeInTheDocument();
    expect(button(messages.page.rescan)).toBeEnabled();
    expect(screen.queryByText(messages.page.empty.title)).toBeNull();
  });

  it("a list that can't be loaded shows an error with Retry", async () => {
    fetchSpy.mockResolvedValue(jsonResponse({ error: { code: "x", message: "boom" } }, 500));
    show();
    expect(await screen.findByText(messages.page.loadError)).toBeInTheDocument();
    expect(button("Retry")).toBeInTheDocument();
  });

  it("formats the time since the scan", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    const units = ["2026-12-03T11:59:40Z", "2026-12-03T11:41:00Z", "2026-12-03T09:00:00Z", "2026-12-01T11:00:00Z"];
    expect(units.map((iso) => ago(iso, now))).toEqual([
      { unit: "now", count: 0 },
      { unit: "minutes", count: 19 },
      { unit: "hours", count: 3 },
      { unit: "days", count: 2 },
    ]);
  });
});

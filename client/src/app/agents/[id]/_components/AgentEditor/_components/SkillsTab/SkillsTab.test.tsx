import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentSkillLink, Skill } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/agents.json";
import { ToastProvider, notify } from "@/lib/toast";
import { SkillsTab } from "./SkillsTab";

const skill = (id: string, name: string, type: Skill["type"], enabled = true): Skill => ({
  id,
  name,
  description: `${name} description`,
  type,
  source: "manual",
  body: "body",
  enabled,
  version: 1,
});

const SKILLS: Skill[] = [
  skill("s-rubric", "pr-quality-rubric", "rubric"),
  skill("s-gate", "phantom-api-gate", "security", false),
  skill("s-then", "no-then-chains", "convention"),
  skill("s-alpha", "alpha-custom", "custom"),
];

let skills: Skill[];
let links: AgentSkillLink[];
let failPost: boolean;
/** When set, each POST waits here until the test releases it. */
let holdPost: (() => Promise<void>) | null;
let posts: string[][];

const json = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  statusText: status < 400 ? "OK" : "Internal Server Error",
  json: async () => body,
});

beforeEach(() => {
  skills = SKILLS;
  // Deliberately out of array order: the `order` field decides.
  links = [
    { agent_id: "ag1", skill_id: "s-gate", order: 1 },
    { agent_id: "ag1", skill_id: "s-rubric", order: 0 },
  ];
  failPost = false;
  holdPost = null;
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      if (path === "/skills") return json(skills);
      if (path === "/agents/ag1/skills" && init?.method === "POST") {
        const ids = (JSON.parse(String(init.body)) as { skill_ids: string[] }).skill_ids;
        posts.push(ids);
        await holdPost?.();
        if (failPost) return json({ error: { code: "internal", message: "DB is down" } }, 500);
        links = ids.map((skill_id, order) => ({ agent_id: "ag1", skill_id, order }));
        return json(links);
      }
      if (path === "/agents/ag1/skills") return json(links);
      return json({ error: { message: `unexpected ${path}` } }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Mirrors the app wiring (lib/providers.tsx): failed mutations raise an error toast. */
function renderTab() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
    mutationCache: new MutationCache({ onError: (e) => notify.error(e.message) }),
  });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents: messages }}>
        <ToastProvider>
          <SkillsTab agentId="ag1" />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const rowNames = () => screen.getAllByRole("listitem").map((li) => li.getAttribute("aria-label"));
const checkbox = (name: string) => screen.getByRole("checkbox", { name: `Link ${name}` });

describe("Agent editor › Skills tab", () => {
  it("lists linked skills in order, then the rest by name; linking appends and saves the whole set", async () => {
    renderTab();
    expect(await screen.findByText("1 of 4 enabled")).toBeInTheDocument();
    expect(rowNames()).toEqual(["pr-quality-rubric", "phantom-api-gate", "alpha-custom", "no-then-chains"]);

    // Linked but globally disabled → a link to the switch; names link to the skill page.
    const gate = screen.getByRole("listitem", { name: "phantom-api-gate" });
    expect(
      within(gate).getByRole("link", { name: "phantom-api-gate: Disabled — turn on in Skills" }),
    ).toHaveAttribute("href", "/skills/s-gate?tab=config");
    expect(screen.getAllByText("Disabled — turn on in Skills")).toHaveLength(1);
    expect(within(gate).getByRole("link", { name: "phantom-api-gate" })).toHaveAttribute("href", "/skills/s-gate");
    expect(within(gate).getByText("security")).toBeInTheDocument();

    fireEvent.click(checkbox("no-then-chains"));
    expect(checkbox("no-then-chains")).toHaveAttribute("aria-checked", "true");
    expect(rowNames()).toEqual(["pr-quality-rubric", "phantom-api-gate", "no-then-chains", "alpha-custom"]);
    await waitFor(() => expect(posts).toEqual([["s-rubric", "s-gate", "s-then"]]));
    expect(await screen.findByText("2 of 4 enabled")).toBeInTheDocument();

    fireEvent.click(checkbox("pr-quality-rubric"));
    await waitFor(() => expect(posts.at(-1)).toEqual(["s-gate", "s-then"]));
    expect(rowNames()).toEqual(["phantom-api-gate", "no-then-chains", "alpha-custom", "pr-quality-rubric"]);
  });

  it("Alt+↓ / Alt+↑ reorder a focused linked row; reordering is off while filtering", async () => {
    renderTab();
    const rubric = await screen.findByRole("listitem", { name: "pr-quality-rubric" });
    rubric.focus();
    fireEvent.keyDown(rubric, { key: "ArrowDown", altKey: true });
    expect(rowNames().slice(0, 2)).toEqual(["phantom-api-gate", "pr-quality-rubric"]);
    await waitFor(() => expect(posts).toEqual([["s-gate", "s-rubric"]]));
    await waitFor(() => expect(screen.getByRole("listitem", { name: "pr-quality-rubric" })).toHaveFocus());

    // Already last among linked: no further move, no request.
    fireEvent.keyDown(screen.getByRole("listitem", { name: "pr-quality-rubric" }), { key: "ArrowDown", altKey: true });
    // Unlinked rows can't be moved.
    fireEvent.keyDown(screen.getByRole("listitem", { name: "alpha-custom" }), { key: "ArrowUp", altKey: true });
    expect(posts).toHaveLength(1);

    fireEvent.change(screen.getByRole("textbox", { name: "Filter skills…" }), { target: { value: "QUALITY" } });
    expect(rowNames()).toEqual(["pr-quality-rubric"]);
    expect(screen.getByText("Clear the filter to reorder.")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("listitem", { name: "pr-quality-rubric" }), { key: "ArrowUp", altKey: true });
    expect(posts).toHaveLength(1);
  });

  it("quick clicks are saved one at a time, in click order", async () => {
    const release: (() => void)[] = [];
    holdPost = () => new Promise((resolve) => release.push(resolve));
    renderTab();
    await screen.findByText("1 of 4 enabled");

    fireEvent.click(checkbox("pr-quality-rubric"));
    fireEvent.click(checkbox("phantom-api-gate"));
    await waitFor(() => expect(posts).toEqual([["s-gate"]]));
    await new Promise((r) => setTimeout(r, 50));
    expect(posts).toHaveLength(1); // the second waits for the first response

    release[0]!();
    await waitFor(() => expect(posts).toEqual([["s-gate"], []]));
    release[1]!();
    expect(await screen.findByText("0 of 4 enabled")).toBeInTheDocument();
    await waitFor(() => expect(links).toEqual([]));
    expect(checkbox("pr-quality-rubric")).toHaveAttribute("aria-checked", "false");
  });

  it("rolls back and toasts when the save fails", async () => {
    failPost = true;
    renderTab();
    await screen.findByText("1 of 4 enabled");
    fireEvent.click(checkbox("alpha-custom"));
    expect(checkbox("alpha-custom")).toHaveAttribute("aria-checked", "true");

    expect(await screen.findByText("DB is down")).toBeInTheDocument();
    expect(checkbox("alpha-custom")).toHaveAttribute("aria-checked", "false");
    expect(rowNames()).toEqual(["pr-quality-rubric", "phantom-api-gate", "alpha-custom", "no-then-chains"]);
  });

  it("shows an empty state pointing to /skills when the workspace has no skills", async () => {
    skills = [];
    links = [];
    renderTab();
    expect(await screen.findByText("No skills yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create one on the Skills page" })).toHaveAttribute("href", "/skills");
  });
});

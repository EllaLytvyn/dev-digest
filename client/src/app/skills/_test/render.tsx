/* Test helpers for the /skills route: real React Query + i18n + toast providers
   (fetch is mocked at the boundary by each test), and a Skill fixture. */
import React from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Skill } from "@devdigest/shared";
import { ToastProvider } from "@/lib/toast";
import messages from "../../../../messages/en/skills.json";

export { messages };

export function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const result = render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
        <ToastProvider>{ui}</ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...result, qc };
}

export function makeSkill(over: Partial<Skill> = {}): Skill {
  return {
    id: "sk1",
    name: "pr-quality-rubric",
    description: "Rubric for evaluating overall PR quality.",
    type: "rubric",
    source: "manual",
    body: "# PR Quality Rubric\n\nEvaluate the PR.",
    enabled: true,
    version: 5,
    evidence_files: null,
    agent_count: 3,
    pull_rate: 0.71,
    accept_rate: 0.74,
    body_tokens: 166,
    ...over,
  };
}

/** A JSON fetch Response stand-in. */
export function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 422 ? "Unprocessable Entity" : "OK",
    json: async () => body,
  } as Response;
}

/* Test helpers for the Conventions route: real React Query + i18n + toast (fetch
   is mocked by each test) and a candidate fixture. */
import React from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ConventionCandidate } from "@devdigest/shared";
import { ToastProvider, notify } from "@/lib/toast";
import messages from "../../../../../../messages/en/conventions.json";
import shell from "../../../../../../messages/en/shell.json";

export { messages };

export function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    mutationCache: new MutationCache({ onError: (e) => notify.error(e.message) }),
  });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ conventions: messages, shell }}>
        <ToastProvider>{ui}</ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

export function makeCandidate(over: Partial<ConventionCandidate> = {}): ConventionCandidate {
  return {
    id: "c1",
    rule: "Errors are shown with toast",
    category: "error handling",
    evidence_path: "src/load.js",
    evidence_snippet: "toast.error(MESSAGES.FETCH);",
    evidence_start_line: 33,
    evidence_end_line: 36,
    evidence_sha: "abc123",
    confidence: 0.6,
    accepted: false,
    rejected: false,
    ...over,
  };
}

/** A JSON fetch Response stand-in. */
export function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status < 300, status, statusText: "", json: async () => body } as Response;
}

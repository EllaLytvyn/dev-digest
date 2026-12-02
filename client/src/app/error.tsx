/* Route-level error boundary: a render error in any page shows this inside the
   root layout (providers, theme, i18n intact) instead of a blank screen. */
"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { ErrorState } from "@devdigest/ui";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("common");
  useEffect(() => {
    // Surface the original error in the browser console for debugging.
    console.error(error);
  }, [error]);
  return <ErrorState fullScreen title={t("states.error")} body={t("errorPage.body")} onRetry={reset} />;
}

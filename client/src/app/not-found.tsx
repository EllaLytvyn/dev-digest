/* Unknown URL → friendly empty state with a way back, instead of Next's default 404. */
"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState } from "@devdigest/ui";

export default function NotFound() {
  const t = useTranslations("common");
  const router = useRouter();
  return (
    <EmptyState
      icon="Search"
      title={t("notFound.title")}
      body={t("notFound.body")}
      cta={t("notFound.cta")}
      onCta={() => router.push("/")}
    />
  );
}

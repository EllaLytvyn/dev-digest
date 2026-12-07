import type { IconName } from "@devdigest/ui";
import type { SkillSource } from "@devdigest/shared";

/** Icon next to the source label (L3): ✎ Manual, 🌐 Community, ⇪ Imported. */
export const SOURCE_ICON = {
  manual: "Edit",
  extracted: "Sparkles",
  community: "Globe",
  imported_url: "Upload",
  imported_file: "Upload",
} as const satisfies Record<SkillSource, IconName>;

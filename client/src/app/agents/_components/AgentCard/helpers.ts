import { MODEL_COLOR } from "./constants";

/** `anthropic/claude-sonnet-4-6` → `claude-sonnet-4-6`; the full id stays in the tooltip. */
export function modelName(model: string): string {
  return model.split("/").pop() || model;
}

/** Resolve the chip colour for an agent's model (unknown → secondary token). */
export function modelColor(model: string): string {
  return MODEL_COLOR[model] ?? "var(--text-secondary)";
}

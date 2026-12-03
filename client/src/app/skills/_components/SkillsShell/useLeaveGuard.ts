"use client";

import React from "react";

/**
 * Unsaved-changes guard for the skill editor (C6 / AC-C14). The editor reports
 * `dirty`; every in-app navigation (tab, another skill, create) asks first via
 * `confirmLeave()`, and a browser reload/close gets the native prompt.
 */
export function useLeaveGuard(message: string) {
  const [dirty, setDirty] = React.useState(false);

  React.useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  /** True when it is fine to leave; confirming discards the draft state. */
  const confirmLeave = () => {
    if (!dirty) return true;
    if (!window.confirm(message)) return false;
    setDirty(false);
    return true;
  };

  return { dirty, setDirty, confirmLeave };
}

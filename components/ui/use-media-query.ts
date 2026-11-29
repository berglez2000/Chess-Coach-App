"use client";
import { useSyncExternalStore } from "react";

/** Whether the window matches `query`. False on the server and until hydration, so render the narrow layout by default. */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    onChange => {
      const list = window.matchMedia?.(query);
      list?.addEventListener("change", onChange);
      return () => list?.removeEventListener("change", onChange);
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}

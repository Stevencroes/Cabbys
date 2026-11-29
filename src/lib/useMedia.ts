// A media query, read live. For the rare layout where CSS alone would put
// the screen and the keyboard in different orders: `order` moves a block
// visually but leaves it where it was in the tab sequence, so a component
// that has to SWAP two blocks at a breakpoint renders them in the other
// order instead, and focus follows what the eye sees.
import { useSyncExternalStore } from "react";

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const mq = window.matchMedia(query);
      mq.addEventListener?.("change", onChange);
      return () => mq.removeEventListener?.("change", onChange);
    },
    () => typeof window.matchMedia === "function" && window.matchMedia(query).matches,
    () => false,
  );
}

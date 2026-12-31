import { useEffect, useState } from "react";

/** How long a shift stays red before the repair moves it. */
export const RED_MS = 900;

/**
 * Newly empty shifts turn red first, so it's clear what went wrong before anything is fixed.
 * `absent` is how many times someone has been marked as out. True once it's time for the fix.
 */
export function useRedFirst(absent: number) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setShown(absent), absent > shown && !still ? RED_MS : 0);
    return () => clearTimeout(timer);
  }, [absent, shown]);
  return shown >= absent;
}

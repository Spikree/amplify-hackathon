import { useEffect, useState, useSyncExternalStore } from "react";
import { getMyShifts, type MyShifts } from "@/lib/me";

/** How often an open page looks for changes, and how long for, so a forgotten tab stops asking. */
const EVERY = 60_000;
const FOR = 30 * EVERY;

const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

export type Seen = {
  /** Kept if a later look fails, so they can still read it without a signal. */
  shifts?: MyShifts;
  /** The link has been replaced or turned off, or isn't one. */
  gone?: boolean;
  /** The last look couldn't reach the server. */
  failed?: boolean;
};

/** The shifts for the link this page was opened with. It looks again whenever they come back to it. */
export function useMyShifts() {
  const token = useSyncExternalStore(onHash, () => window.location.hash.slice(1), () => undefined);
  const [seen, setSeen] = useState<Seen & { token?: string }>({});
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (token === undefined) return;
    let looking = false;
    let closed = false;
    let cameBack = Date.now();
    async function look() {
      if (looking) return;
      looking = true;
      const answer = await getMyShifts(token!).catch(() => undefined);
      looking = false;
      if (closed) return;
      setSeen((before) => {
        if (answer?.ok) return { token, shifts: answer };
        if (answer) return { token, gone: true };
        return { token, shifts: before.token === token ? before.shifts : undefined, failed: true };
      });
    }
    const back = () => {
      if (document.hidden) return;
      cameBack = Date.now();
      look();
    };
    look();
    const timer = setInterval(() => !document.hidden && Date.now() - cameBack < FOR && look(), EVERY);
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      closed = true;
      clearInterval(timer);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [token, tries]);

  // What's here might be for a link that was open before.
  const now: Seen = seen.token === token ? seen : {};
  return { ...now, tryAgain: () => setTries(tries + 1) };
}

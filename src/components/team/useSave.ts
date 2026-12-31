import { useState } from "react";
import type { SaveResult } from "@/server/save";

/** Runs one change at a time, and keeps the message if it's refused. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function save<T extends SaveResult>(
    change: () => Promise<T>,
    onDone?: (result: T & { ok: true }) => void,
  ) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const result = await change();
      if (!result.ok) setProblem(result.message);
      else onDone?.(result as T & { ok: true });
    } catch {
      setProblem("We can’t reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, problem, save, clear: () => setProblem("") };
}

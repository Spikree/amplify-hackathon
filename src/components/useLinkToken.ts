import { useSyncExternalStore } from "react";

const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

/**
 * The secret part of the link this page was opened with, which comes after the # so it's never in
 * an address sent to a server. Undefined until the page is running in a browser.
 */
export const useLinkToken = () =>
  useSyncExternalStore(onHash, () => window.location.hash.slice(1), () => undefined);

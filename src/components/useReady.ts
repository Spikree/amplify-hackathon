import { useSyncExternalStore } from "react";

/**
 * False in the page the server sends, and true once React is running in the browser. Before that, a
 * form that keeps its values in React misses anything that's changed, and would save the old value.
 */
export const useReady = () => useSyncExternalStore(() => () => {}, () => true, () => false);

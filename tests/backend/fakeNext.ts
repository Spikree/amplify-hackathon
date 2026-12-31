import { AsyncLocalStorage } from "node:async_hooks";
import { expect } from "vitest";
import { confirmedAccount, testOrigin, testPassword } from "../local-backend";

/** Stands in for the parts of Next.js that need a browser. Use it with `vi.mock`. */

/** One browser's cookies. */
export type Jar = Map<string, string>;

let current: Jar = new Map();
const own = new AsyncLocalStorage<Jar>();

/** Everything after this comes from this browser. */
export const as = (jar: Jar) => void (current = jar);
/** Only `work` comes from this browser, so several can be used at once. */
export const at = <T>(jar: Jar, work: () => T) => own.run(jar, work);

export const headers = async () => new Headers({ origin: testOrigin });
export const cookies = async () => {
  const jar = own.getStore() ?? current;
  return {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => jar.set(name, value),
    delete: (name: string) => jar.delete(name),
  };
};
export const io = async () => {};
export const refresh = () => {};

/** Signs someone up and logs them in. Gives back their browser. */
export async function newManager(name: string): Promise<Jar> {
  const { logIn } = await import("@/lib/auth");
  const jar: Jar = new Map();
  const email = await confirmedAccount(name);
  expect(await at(jar, () => logIn({ email, password: testPassword }))).toEqual({ ok: true });
  return jar;
}

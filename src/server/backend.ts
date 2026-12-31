import "server-only";

/** Sends requests to Amplify's backend. Used by: auth.ts (logins) and team.ts (reading data). */

/** How long to wait for a sleeping database, which wakes within a few seconds. */
const WAKE_MS = 20_000;
/** How long to wait for any one answer. */
const REQUEST_MS = 10_000;

/** The backend's address and public key. */
export function backend() {
  const url = process.env.AMPLIFY_BACKEND_URL;
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("No backend. Start the app with `aws amplifygen3 local run`.");
  return { url, key };
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** How long a busy backend asks us to wait, up to 5 seconds. */
const pauseFor = (response: Response) =>
  Math.min(Number(response.headers.get("retry-after")) || 1, 5) * 1000;

/** Sends a request, and tries again while the database wakes up. */
export async function sendToBackend(
  path: string,
  { headers, ...options }: { method?: string; headers?: Record<string, string>; body?: string } = {},
) {
  const { url, key } = backend();
  const send = () =>
    fetch(`${url}${path}`, {
      ...options,
      headers: { apikey: key, ...headers },
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_MS),
    });

  const giveUp = Date.now() + WAKE_MS;
  let response = await send();
  // 503 means the database is still waking up, and nothing was done.
  while (response.status === 503 && Date.now() + pauseFor(response) <= giveUp) {
    await wait(pauseFor(response));
    response = await send();
  }
  return response;
}

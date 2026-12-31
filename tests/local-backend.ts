import { existsSync, readFileSync } from "node:fs";

/** What `aws amplifygen3 local run` recorded about the backend on this computer. */
const local = existsSync("amplify.local.json")
  ? (JSON.parse(readFileSync("amplify.local.json", "utf8")).local ?? {})
  : {};

export const backendUrl: string | undefined = local.endpoint;
export const mailUrl: string | undefined = local.mail_url;
/**
 * The backend trusts the app at `localhost` and at `127.0.0.1`. `local run` uses the first, so
 * tests use the second and both can run at once.
 */
export const testHost = "127.0.0.1";
export const testPort: number = local.frontend_port ?? 3123;
export const testOrigin = `http://${testHost}:${testPort}`;
/** The same on every computer, and only works on this one, so it isn't a secret. */
export const backendEnv: Record<string, string> = backendUrl
  ? { AMPLIFY_BACKEND_URL: backendUrl, AMPLIFY_BACKEND_PUBLISHABLE_KEY: "hpk_v1.local" }
  : {};

export const newEmail = () => `test-${crypto.randomUUID().slice(0, 8)}@covered-test.dev`;

const json = async (url: string) => (await fetch(url)).json();

export async function emailsTo(address: string): Promise<string[]> {
  const query = encodeURIComponent(`to:"${address}"`);
  const { messages } = await json(`${mailUrl}/api/v1/search?query=${query}`);
  return messages.map(({ ID }: { ID: string }) => ID);
}

/** The link in the newest email to this address, once there are at least `count` of them. */
export async function linkSentTo(address: string, count = 1): Promise<string> {
  for (let tries = 0; tries < 50; tries++) {
    const ids = await emailsTo(address);
    if (ids.length >= count) {
      const { Text } = await json(`${mailUrl}/api/v1/message/${ids[0]}`);
      const link = /https?:\/\/\S+/.exec(Text)?.[0];
      if (!link) throw new Error("The email has no link.");
      return link;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("The email didn't arrive.");
}

export const testPassword = "correct horse";

/** Signs someone up without the screens, for tests about something else. */
export async function confirmedAccount(name = "Alex"): Promise<string> {
  const email = newEmail();
  await fetch(`${backendUrl}/auth/sign-up/email`, {
    method: "POST",
    headers: {
      apikey: backendEnv.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
      "content-type": "application/json",
      origin: backendUrl!,
    },
    body: JSON.stringify({ name, email, password: testPassword }),
  });
  await fetch(await linkSentTo(email));
  return email;
}

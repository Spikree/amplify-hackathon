/**
 * The only place the login screens talk to an account system.
 * Placeholder: every call is refused until Amplify Auth is connected.
 */
export type AuthResult = { ok: true; confirmEmail?: boolean } | { ok: false; message: string };

const notConnected: AuthResult = {
  ok: false,
  message: "Accounts aren’t switched on yet. You can still try the example rota on the home page.",
};

export const signUp: (details: {
  name: string;
  email: string;
  password: string;
}) => Promise<AuthResult> = async () => notConnected;

export const logIn: (details: { email: string; password: string }) => Promise<AuthResult> =
  async () => notConnected;

export const requestPasswordReset: (email: string) => Promise<AuthResult> = async () =>
  notConnected;

export const resetPassword: (details: { token: string; password: string }) => Promise<AuthResult> =
  async () => notConnected;

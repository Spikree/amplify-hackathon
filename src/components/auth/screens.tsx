"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  confirmEmail,
  logIn,
  requestPasswordReset,
  resetPassword,
  sendCode,
  signUp,
  type AuthResult,
} from "@/lib/auth";
import { Button } from "@/components/ui/button";
import {
  AuthForm,
  codeField,
  emailField,
  nameField,
  newPasswordField,
  passwordField,
  withoutSpaces,
} from "./AuthForm";
import { AuthScreen } from "./AuthScreen";

/** Where a manager lands once they are logged in. */
const HOME = "/app";

const textLink = "rounded font-semibold underline underline-offset-4 hover:decoration-2";
/** The lines under a form. */
const below = "pt-6 text-center";

type Login = { email: string; password: string };

const Address = ({ children }: { children: string }) => (
  <strong className="break-words">{children}</strong>
);

const TextButton = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <button type="button" onClick={onClick} className={`cursor-pointer ${textLink}`}>
    {children}
  </button>
);

export function LoginScreen() {
  const router = useRouter();
  /** The password was right, but they haven't confirmed their email. */
  const [unconfirmed, setUnconfirmed] = useState<Login>();
  const shift = { who: "You", job: "Back on shift" };

  if (unconfirmed) {
    return (
      <ConfirmScreen
        login={unconfirmed}
        title="Confirm your email"
        intro={
          <>
            You haven’t done this yet, so we’ve sent a code to <Address>{unconfirmed.email}</Address>.
            It works for 15 minutes.
          </>
        }
        shift={shift}
      >
        <p className={below}>
          <TextButton onClick={() => setUnconfirmed(undefined)}>Back to log in</TextButton>
        </p>
      </ConfirmScreen>
    );
  }

  return (
    <AuthScreen title="Log in" intro="Pick up the rota where you left it." shift={shift}>
      <AuthForm
        fields={[emailField, passwordField]}
        button="Log in"
        busyButton="Logging in…"
        submit={({ email, password }) => logIn({ email: email.trim(), password })}
        onDone={({ confirm }, { email, password }) =>
          confirm ? setUnconfirmed({ email: email.trim(), password }) : router.replace(HOME)
        }
      />
      <p className={below}>
        <Link href="/forgot-password" className={textLink}>
          Forgot your password?
        </Link>
      </p>
      <p className="pt-2 text-center">
        New here?{" "}
        <Link href="/signup" className={textLink}>
          Sign up
        </Link>
      </p>
    </AuthScreen>
  );
}

export function SignupScreen() {
  const [name, setName] = useState("");
  const [login, setLogin] = useState<Login>();
  const shift = { who: name.trim() || "Your name", job: "Runs the rota" };

  if (login) {
    return (
      <ConfirmScreen
        login={login}
        title="Check your email"
        intro={
          <>
            We’ve sent a code to <Address>{login.email}</Address>. Type it here within 15 minutes to
            finish signing up.
          </>
        }
        shift={shift}
      >
        <p className={below}>
          Wrong address? <TextButton onClick={() => setLogin(undefined)}>Start again</TextButton>
        </p>
        <p className="pt-2 text-center">
          Already have an account?{" "}
          <Link href="/login" className={textLink}>
            Log in
          </Link>
        </p>
      </ConfirmScreen>
    );
  }

  return (
    <AuthScreen
      title="Sign up"
      intro="For whoever runs the rota. Your staff won’t need an account."
      shift={shift}
    >
      <AuthForm
        fields={[nameField, emailField, newPasswordField]}
        button="Sign up"
        busyButton="Signing up…"
        submit={({ name, email, password }) =>
          signUp({ name: name.trim(), email: email.trim(), password })
        }
        onDone={(_, { email, password }) => setLogin({ email: email.trim(), password })}
        onType={(field, value) => field === "name" && setName(value)}
      />
      <p className={below}>
        Already signed up?{" "}
        <Link href="/login" className={textLink}>
          Log in
        </Link>
      </p>
    </AuthScreen>
  );
}

/** Asks for the code we emailed, then logs in with the password they've already typed. */
function ConfirmScreen({
  login,
  title,
  intro,
  shift,
  children,
}: {
  login: Login;
  title: string;
  intro: ReactNode;
  shift: { who: string; job: string };
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <AuthScreen arrived title={title} intro={intro} shift={shift}>
      <AuthForm
        fields={[codeField]}
        button="Confirm email"
        busyButton="Confirming…"
        submit={({ code }) => confirmEmail({ ...login, code: withoutSpaces(code) })}
        onDone={() => router.replace(HOME)}
      />
      <SendAgain send={() => sendCode(login.email)} />
      {children}
    </AuthScreen>
  );
}

export function ForgotPasswordScreen() {
  const [sentTo, setSentTo] = useState("");
  const [changed, setChanged] = useState(false);

  if (changed) {
    return (
      <AuthScreen
        arrived
        title="Password changed"
        intro="Use your new password to log in."
        shift={{ who: "You", job: "Back on shift" }}
      >
        <BackToLogin />
      </AuthScreen>
    );
  }

  const shift = { who: "You", job: "Back in a minute" };
  if (sentTo) {
    return (
      <AuthScreen
        arrived
        title="Check your email"
        intro={
          <>
            If <Address>{sentTo}</Address> has an account, we’ve sent it a code. Type it here within
            15 minutes, with your new password.
          </>
        }
        shift={shift}
      >
        <AuthForm
          key={sentTo}
          fields={[codeField, { ...newPasswordField, label: "New password" }]}
          button="Change password"
          busyButton="Changing…"
          submit={({ code, password }) =>
            resetPassword({ email: sentTo, code: withoutSpaces(code), password })
          }
          onDone={() => setChanged(true)}
        />
        <SendAgain send={() => requestPasswordReset(sentTo)} />
        <BackToLogin />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen
      title="Forgot your password?"
      intro="Enter your email and we’ll send you a code to set a new one."
      shift={shift}
    >
      <AuthForm
        fields={[emailField]}
        button="Send the code"
        busyButton="Sending…"
        submit={({ email }) => requestPasswordReset(email.trim())}
        onDone={(_, { email }) => setSentTo(email.trim())}
      />
      <BackToLogin />
    </AuthScreen>
  );
}

function BackToLogin() {
  return (
    <p className={below}>
      <Link href="/login" className={textLink}>
        Go to log in
      </Link>
    </p>
  );
}

/** Amplify only sends 100 emails a day, so the button waits a minute each time. */
function SendAgain({ send }: { send: () => Promise<AuthResult> }) {
  const [sends, setSends] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 60_000);
    return () => clearTimeout(timer);
  }, [sends]);

  async function sendAgain() {
    if (!ready || busy) return;
    setBusy(true);
    setProblem("");
    try {
      const result = await send();
      if (!result.ok) return setProblem(result.message);
      setReady(false);
      setSends(sends + 1);
    } catch {
      setProblem("We can’t reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-8 text-center">
      <p>Nothing there? Check your spam folder first.</p>
      <Button
        variant="secondary"
        aria-disabled={!ready || busy}
        onClick={sendAgain}
        className="mt-4"
      >
        {busy ? "Sending…" : "Send a new code"}
      </Button>
      <p role="status" className="pt-3 text-sm text-muted-foreground">
        {problem ||
          (ready
            ? ""
            : sends > 0
              ? "Sent. Only the newest code works. You can ask for another in a minute."
              : "You can ask for another in a minute.")}
      </p>
    </div>
  );
}

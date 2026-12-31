"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  logIn,
  requestPasswordReset,
  resetPassword,
  sendConfirmation,
  signUp,
} from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { AuthForm, emailField, nameField, newPasswordField, passwordField } from "./AuthForm";
import { AuthScreen } from "./AuthScreen";

/** Where a manager lands once they are logged in. */
const HOME = "/app";

const textLink = "rounded font-semibold underline underline-offset-4 hover:decoration-2";
/** The lines under a form. */
const below = "pt-6 text-center";

/** `notice` shows above the form, such as after confirming an email. */
export function LoginScreen({ notice }: { notice?: ReactNode }) {
  const router = useRouter();
  return (
    <AuthScreen
      title="Log in"
      intro="Pick up the rota where you left it."
      shift={{ who: "You", job: "Back on shift" }}
    >
      {notice}
      <AuthForm
        fields={[emailField, passwordField]}
        button="Log in"
        busyButton="Logging in…"
        submit={({ email, password }) => logIn({ email: email.trim(), password })}
        onDone={() => router.replace(HOME)}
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
  const [sentTo, setSentTo] = useState("");
  const shift = { who: name.trim() || "Your name", job: "Runs the rota" };

  if (sentTo) {
    return (
      <AuthScreen
        arrived
        title="Check your email"
        intro={
          <>
            We’ve sent a link to <strong className="break-words">{sentTo}</strong>. Open it within
            an hour to finish signing up.
          </>
        }
        shift={shift}
      >
        <SendAgain email={sentTo} />
        <p className={below}>
          Already have an account? We won’t email you again, so{" "}
          <Link href="/login" className={textLink}>
            log in
          </Link>
          .
        </p>
        <p className="pt-2 text-center">
          Wrong address?{" "}
          <button
            type="button"
            onClick={() => setSentTo("")}
            className={`cursor-pointer ${textLink}`}
          >
            Start again
          </button>
        </p>
      </AuthScreen>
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
        onDone={(_, { email }) => setSentTo(email.trim())}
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

export function ForgotPasswordScreen() {
  const [sentTo, setSentTo] = useState("");
  const shift = { who: "You", job: "Back in a minute" };

  return sentTo ? (
    <AuthScreen
      arrived
      title="Check your email"
      intro={
        <>
          If <strong className="break-words">{sentTo}</strong> has an account, we’ve sent it a link
          to set a new password. The link works for an hour.
        </>
      }
      shift={shift}
    >
      <BackToLogin />
    </AuthScreen>
  ) : (
    <AuthScreen
      title="Forgot your password?"
      intro="Enter your email and we’ll send you a link to set a new one."
      shift={shift}
    >
      <AuthForm
        fields={[emailField]}
        button="Send the link"
        busyButton="Sending…"
        submit={({ email }) => requestPasswordReset(email.trim())}
        onDone={(_, { email }) => setSentTo(email.trim())}
      />
      <BackToLogin />
    </AuthScreen>
  );
}

export function ResetPasswordScreen() {
  const [changed, setChanged] = useState(false);
  const shift = { who: "You", job: "Back on shift" };

  return changed ? (
    <AuthScreen
      arrived
      title="Password changed"
      intro="Use your new password to log in."
      shift={shift}
    >
      <BackToLogin />
    </AuthScreen>
  ) : (
    <AuthScreen title="Set a new password" intro="Then log in with it." shift={shift}>
      <AuthForm
        fields={[{ ...newPasswordField, label: "New password" }]}
        button="Change password"
        busyButton="Changing…"
        submit={async ({ password }) => {
          const token = new URLSearchParams(window.location.search).get("token");
          return token
            ? resetPassword({ token, password })
            : { ok: false, message: "This link is incomplete. Ask for a new one." };
        }}
        onDone={() => setChanged(true)}
      />
      <p className={below}>
        <Link href="/forgot-password" className={textLink}>
          Ask for a new link
        </Link>
      </p>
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

/** The backend sends one link a minute at most, so the button waits for that. */
function SendAgain({ email }: { email: string }) {
  const [sends, setSends] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 60_000);
    return () => clearTimeout(timer);
  }, [sends]);

  async function send() {
    if (!ready || busy) return;
    setBusy(true);
    setProblem("");
    try {
      const result = await sendConfirmation(email);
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
        onClick={send}
        className="mt-4"
      >
        {busy ? "Sending…" : "Send it again"}
      </Button>
      <p role="status" className="pt-3 text-sm text-muted-foreground">
        {problem ||
          (ready
            ? ""
            : sends > 0
              ? "Sent again. You can ask for another in a minute."
              : "You can ask for another in a minute.")}
      </p>
    </div>
  );
}

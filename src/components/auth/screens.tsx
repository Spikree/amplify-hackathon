"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { logIn, requestPasswordReset, resetPassword, signUp } from "@/lib/auth";
import { AuthForm, emailField, nameField, newPasswordField, passwordField } from "./AuthForm";
import { AuthScreen } from "./AuthScreen";

/** Where a manager lands once they are logged in. */
const HOME = "/app";

const textLink = "font-bold underline underline-offset-4 hover:decoration-2";

export function LoginScreen() {
  const router = useRouter();
  return (
    <AuthScreen
      title="Log in"
      intro="Pick up the rota where you left it."
      shift={{ who: "You", job: "Back on shift" }}
    >
      <AuthForm
        fields={[emailField, passwordField]}
        button="Log in"
        busyButton="Logging in…"
        submit={({ email, password }) => logIn({ email: email.trim(), password })}
        onDone={() => router.replace(HOME)}
      />
      <p className="pt-6">
        <Link href="/forgot-password" className={textLink}>
          Forgot your password?
        </Link>
      </p>
      <p className="pt-2">
        New here?{" "}
        <Link href="/signup" className={textLink}>
          Sign up
        </Link>
      </p>
    </AuthScreen>
  );
}

export function SignupScreen() {
  const router = useRouter();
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
            We’ve sent a link to <strong className="break-words">{sentTo}</strong>. Open it to
            finish signing up.
          </>
        }
        shift={shift}
      >
        <p className="pt-6">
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
        onDone={({ confirmEmail }, { email }) =>
          confirmEmail ? setSentTo(email.trim()) : router.replace(HOME)
        }
        onType={(field, value) => field === "name" && setName(value)}
      />
      <p className="pt-6">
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
      <p className="pt-6">
        <Link href="/forgot-password" className={textLink}>
          Ask for a new link
        </Link>
      </p>
    </AuthScreen>
  );
}

function BackToLogin() {
  return (
    <p className="pt-6">
      <Link href="/login" className={textLink}>
        Go to log in
      </Link>
    </p>
  );
}

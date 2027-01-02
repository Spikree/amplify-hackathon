"use client";

import { TriangleAlert } from "lucide-react";
import { useState, type SubmitEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AuthResult } from "@/lib/auth";

export type Field = {
  name: string;
  label: string;
  type: "text" | "email" | "password";
  /** Brings up the number keys on a phone. */
  digits?: boolean;
  autoComplete: string;
  hint?: string;
  /** Says what is wrong, or nothing if the value is fine. */
  check: (value: string) => string | undefined;
};

export const nameField: Field = {
  name: "name",
  label: "Your name",
  type: "text",
  autoComplete: "name",
  check: (value) => (value.trim() ? undefined : "Enter your name."),
};

export const emailField: Field = {
  name: "email",
  label: "Email",
  type: "email",
  autoComplete: "email",
  check: (value) =>
    /^\S+@\S+\.\S+$/.test(value.trim())
      ? undefined
      : "Enter an email address, like alex@example.com.",
};

export const passwordField: Field = {
  name: "password",
  label: "Password",
  type: "password",
  autoComplete: "current-password",
  check: (value) => (value ? undefined : "Enter your password."),
};

export const newPasswordField: Field = {
  ...passwordField,
  autoComplete: "new-password",
  hint: "At least 8 characters.",
  check: (value) => (value.length >= 8 ? undefined : "Use at least 8 characters."),
};

/** People may copy or type a code with spaces in it. */
export const withoutSpaces = (code: string) => code.replace(/\s/g, "");

export const codeField: Field = {
  name: "code",
  label: "Code",
  type: "text",
  digits: true,
  autoComplete: "one-time-code",
  hint: "The 8 numbers in the email.",
  check: (value) =>
    /^\d{8}$/.test(withoutSpaces(value)) ? undefined : "Enter the 8 numbers in the email.",
};

export function AuthForm({
  fields,
  button,
  busyButton,
  submit,
  onDone,
  onType,
}: {
  fields: Field[];
  button: string;
  busyButton: string;
  submit: (values: Record<string, string>) => Promise<AuthResult>;
  onDone: (result: AuthResult & { ok: true }, values: Record<string, string>) => void;
  onType?: (name: string, value: string) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const found = Object.fromEntries(
      fields.map(({ name, check }) => [name, check(values[name] ?? "")]),
    );
    setErrors(found);
    setProblem("");
    const firstWrong = fields.find(({ name }) => found[name]);
    if (firstWrong) {
      form.querySelector<HTMLInputElement>(`[name="${firstWrong.name}"]`)?.focus();
      return;
    }

    setBusy(true);
    try {
      const result = await submit(values);
      if (result.ok) onDone(result, values);
      else setProblem(result.message);
    } catch {
      setProblem("We can’t reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    // method="post" keeps the password out of the address bar if the page hasn't finished loading.
    <form method="post" noValidate onSubmit={handleSubmit} className="flex flex-col gap-5 pt-8">
      {fields.map((field) => (
        <FieldRow
          key={field.name}
          field={field}
          value={values[field.name] ?? ""}
          error={errors[field.name]}
          onChange={(value) => {
            setValues((old) => ({ ...old, [field.name]: value }));
            setErrors((old) => ({ ...old, [field.name]: undefined }));
            onType?.(field.name, value);
          }}
        />
      ))}
      <div role="alert">
        {problem && (
          <p className="flex gap-3 rounded-2xl bg-muted px-4 py-3 leading-snug">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            {problem}
          </p>
        )}
      </div>
      <Button type="submit" size="lg" aria-disabled={busy} className="aria-disabled:cursor-wait">
        {busy ? busyButton : button}
      </Button>
    </form>
  );
}

function FieldRow({
  field: { name, label, type, digits, autoComplete, hint },
  value,
  error,
  onChange,
}: {
  field: Field;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const secret = type === "password";
  const note = error ?? hint;

  return (
    <div>
      <label htmlFor={name} className="font-semibold">
        {label}
      </label>
      <div className="relative pt-2">
        <Input
          id={name}
          name={name}
          type={secret && visible ? "text" : type}
          inputMode={digits ? "numeric" : undefined}
          autoComplete={autoComplete}
          autoCapitalize={type === "text" ? "words" : "none"}
          spellCheck={false}
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={note ? `${name}-note` : undefined}
          className={secret ? "pr-20" : digits ? "tracking-[0.25em] tabular-nums" : ""}
        />
        {secret && (
          <button
            type="button"
            onClick={() => setVisible(!visible)}
            aria-label={visible ? "Hide password" : "Show password"}
            className="absolute right-0 bottom-0 h-12 cursor-pointer rounded-2xl px-4 font-semibold underline-offset-4 hover:underline"
          >
            {visible ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {note && (
        <p
          id={`${name}-note`}
          className={`pt-2 text-sm ${error ? "font-medium text-destructive" : "text-muted-foreground"}`}
        >
          {note}
        </p>
      )}
    </div>
  );
}

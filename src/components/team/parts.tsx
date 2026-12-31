"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { SaveResult } from "@/server/save";
import { useSave } from "./useSave";

/** A labelled box to type in. */
export function TextField({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & ComponentProps<"input">) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} autoComplete="off" aria-describedby={hint && `${id}-hint`} {...input} />
      {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
    </Field>
  );
}

export const hoursInput = {
  type: "number",
  inputMode: "decimal",
  required: true,
  min: 0,
  step: 0.5,
} as const;

/** The one place a form says why it wasn't saved. */
export const Problem = ({ children }: { children: string }) =>
  children && <FieldError>{children}</FieldError>;

/** Asks once more before doing something that can't be undone. */
export function ConfirmDialog({
  title,
  description,
  confirm,
  variant = "destructive",
  change,
  onClose,
}: {
  title: string;
  description: ReactNode;
  confirm: string;
  variant?: ComponentProps<typeof Button>["variant"];
  change: () => Promise<SaveResult>;
  onClose: (done: boolean) => void;
}) {
  const { busy, problem, save } = useSave();
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <Problem>{problem}</Problem>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button
            variant={variant}
            disabled={busy}
            onClick={() => save(change, () => onClose(true))}
          >
            {confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

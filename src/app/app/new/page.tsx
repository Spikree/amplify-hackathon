import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Mark } from "@/components/Mark";
import { TeamForm } from "@/components/team/TeamForm";
import { Button } from "@/components/ui/button";
import { logOut } from "@/lib/auth";
import { requireManager } from "@/server/auth";
import { findInvite, getTeam, INVITE_COOKIE } from "@/server/team";

export const metadata: Metadata = { title: "Set up your team | Covered" };

export default function Page() {
  return (
    <div className="dashboard min-h-svh bg-muted text-base">
      <header className="flex items-center justify-between border-b bg-background px-4 py-3 sm:px-8">
        <Link href="/" className="inline-flex items-center gap-2.5 font-display text-xl">
          <Mark className="size-8" />
          Covered
        </Link>
        <form action={logOut}>
          <Button type="submit" variant="outline">
            Log out
          </Button>
        </form>
      </header>
      <main className="mx-auto max-w-xl px-4 py-10">
        <Suspense fallback={<p>Opening your team…</p>}>
          <Start />
        </Suspense>
      </main>
    </div>
  );
}

async function Start() {
  const [{ name }, team] = await Promise.all([requireManager(), getTeam()]);
  if (team) redirect("/app");
  const token = (await cookies()).get(INVITE_COOKIE)?.value;
  const invite = token ? await findInvite(token) : null;
  return (
    <>
      <h1 className="break-words text-3xl font-bold tracking-tight">Welcome, {name}</h1>
      <p className="pt-2 pb-6 text-muted-foreground">
        Set up your team first. You can change any of this later.
      </p>
      {invite && (
        <p className="mb-6 rounded-lg border border-board-green bg-card p-4">
          You’ve been invited to run <strong className="break-words">{invite.team}</strong>.{" "}
          <Link href={`/join/${token}`} className="font-bold underline underline-offset-4">
            Open your invite
          </Link>
        </p>
      )}
      <div className="rounded-xl bg-card shadow-card p-5 sm:p-7">
        <TeamForm zones={Intl.supportedValuesOf("timeZone")} />
      </div>
    </>
  );
}

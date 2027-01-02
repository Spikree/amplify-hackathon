import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { TeamForm } from "@/components/team/TeamForm";
import { Tray } from "@/components/Tray";
import { Button } from "@/components/ui/button";
import { logOut } from "@/lib/auth";
import { createTeam } from "@/lib/team";
import { requireManager } from "@/server/auth";
import { findInvite, getTeam, INVITE_COOKIE } from "@/server/team";

export const metadata: Metadata = { title: "Set up your team | Covered" };

export default function Page() {
  return (
    <>
      <SiteHeader links={false}>
        <form action={logOut} className="ml-auto">
          <Button type="submit" variant="secondary">
            Log out
          </Button>
        </form>
      </SiteHeader>
      <main className="wrap pt-10 pb-20 [--wrap:38rem] sm:pt-16">
        <Suspense fallback={<p>Opening your team…</p>}>
          <Start />
        </Suspense>
      </main>
    </>
  );
}

async function Start() {
  const [{ name }, team] = await Promise.all([requireManager(), getTeam()]);
  if (team) redirect("/app");
  const token = (await cookies()).get(INVITE_COOKIE)?.value;
  const invite = token ? await findInvite(token) : null;
  return (
    <>
      <h1 className="text-title wrap-anywhere">Welcome, {name}</h1>
      <p className="pt-3 pb-8 text-lg text-muted-foreground">
        Set up your team first. You can change any of this later.
      </p>
      {invite && (
        <p className="mb-4 rounded-3xl bg-shift-yellow/25 p-6">
          You’ve been invited to run{" "}
          <strong className="font-semibold wrap-anywhere">{invite.team}</strong>.{" "}
          <Link
            href={`/join#${token}`}
            className="rounded font-semibold underline underline-offset-4"
          >
            Open your invite
          </Link>
        </p>
      )}
      <Tray>
        <TeamForm zones={Intl.supportedValuesOf("timeZone")} change={createTeam} />
      </Tray>
    </>
  );
}

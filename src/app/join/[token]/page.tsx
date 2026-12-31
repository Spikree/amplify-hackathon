import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Mark } from "@/components/Mark";
import { JoinButton } from "@/components/team/JoinButton";
import { Button } from "@/components/ui/button";
import { rememberInvite } from "@/lib/team";
import { getManager } from "@/server/auth";
import { findInvite, getTeam } from "@/server/team";

export const metadata: Metadata = { title: "Join a team | Covered", robots: { index: false } };

const link = "font-bold underline underline-offset-4 hover:decoration-2";

export default function Page({ params }: PageProps<"/join/[token]">) {
  return (
    <div className="px-(--edge) pb-12 pt-5 lg:pt-7">
      <Link href="/" className="inline-flex items-center gap-2.5 font-display text-xl sm:text-2xl">
        <Mark className="size-8 sm:size-9" />
        Covered
      </Link>
      <main className="max-w-[40rem] pt-10">
        <Suspense fallback={<p className="text-xl">Opening your invite…</p>}>
          <Join params={params} />
        </Suspense>
      </main>
    </div>
  );
}

async function Join({ params }: Pick<PageProps<"/join/[token]">, "params">) {
  const { token } = await params;
  const [invite, manager] = await Promise.all([findInvite(token), getManager()]);
  const title = "font-display text-[clamp(2rem,9vw,2.75rem)] leading-[1.05] break-words";
  if (!invite)
    return (
      <>
        <h1 className={title}>This invite doesn’t work any more</h1>
        <p className="pt-3 text-xl">
          Invites work once, for 7 days. Ask the manager who sent it for a new one.
        </p>
        <p className="pt-6">
          <Link href={manager ? "/app" : "/login"} className={link}>
            {manager ? "Go to your team" : "Go to log in"}
          </Link>
        </p>
      </>
    );
  if (!manager)
    return (
      <>
        <h1 className={title}>Help run {invite.team}</h1>
        <p className="pt-3 text-xl text-pretty">
          You’ve been invited to manage this team’s rota. Sign up or log in, and your invite will
          be waiting.
        </p>
        <div className="flex flex-wrap gap-3 pt-6">
          <form action={rememberInvite.bind(null, token, "signup")}>
            <Button size="lg">Sign up</Button>
          </form>
          <form action={rememberInvite.bind(null, token, "login")}>
            <Button size="lg" variant="outline">Log in</Button>
          </form>
        </div>
      </>
    );
  const team = await getTeam();
  return (
    <>
      <h1 className={title}>Help run {invite.team}</h1>
      {team ? (
        <p className="pt-3 text-xl text-pretty">
          You already run {team.name}, and for now each person can only run one team. To join this
          one, leave {team.name} first or use a different account.{" "}
          <Link href="/app" className={link}>
            Go to {team.name}
          </Link>
        </p>
      ) : (
        <>
          <p className="pt-3 pb-6 text-xl text-pretty">
            You’ll join as <strong className="break-all">{manager.email}</strong>, and can see and
            change everything in this team.
          </p>
          <JoinButton token={token} team={invite.team} />
        </>
      )}
    </>
  );
}

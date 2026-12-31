import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Message } from "@/components/Message";
import { SiteHeader } from "@/components/SiteHeader";
import { JoinButton } from "@/components/team/JoinButton";
import { Button } from "@/components/ui/button";
import { rememberInvite } from "@/lib/team";
import { getManager } from "@/server/auth";
import { findInvite, getTeam } from "@/server/team";

export const metadata: Metadata = { title: "Join a team | Covered", robots: { index: false } };

export default function Page({ params }: PageProps<"/join/[token]">) {
  return (
    <>
      <SiteHeader links={false} />
      <main className="wrap">
        <Suspense fallback={<p className="py-24 text-center text-lg">Opening your invite…</p>}>
          <Join params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Join({ params }: Pick<PageProps<"/join/[token]">, "params">) {
  const { token } = await params;
  const [invite, manager] = await Promise.all([findInvite(token), getManager()]);
  if (!invite)
    return (
      <Message
        title="This invite doesn’t work any more"
        text="Invites work once, for 7 days. Ask the manager who sent it for a new one."
      >
        <Button asChild size="lg">
          <Link href={manager ? "/app" : "/login"}>
            {manager ? "Go to your team" : "Go to log in"}
          </Link>
        </Button>
      </Message>
    );

  const title = `Help run ${invite.team}`;
  if (!manager)
    return (
      <Message
        title={title}
        text="You’ve been invited to manage this team’s rota. Sign up or log in, and your invite will be waiting."
      >
        <form action={rememberInvite.bind(null, token, "signup")}>
          <Button size="lg">Sign up</Button>
        </form>
        <form action={rememberInvite.bind(null, token, "login")}>
          <Button size="lg" variant="secondary">
            Log in
          </Button>
        </form>
      </Message>
    );

  const team = await getTeam();
  if (team)
    return (
      <Message
        title={title}
        text={`You already run ${team.name}, and for now each person can only run one team. To join this one, leave ${team.name} first or use a different account.`}
      >
        <Button asChild size="lg" className="max-w-full">
          <Link href="/app">
            <span className="truncate">Go to {team.name}</span>
          </Link>
        </Button>
      </Message>
    );
  return (
    <Message
      title={title}
      text={
        <>
          You’ll join as <strong className="font-semibold break-all">{manager.email}</strong>, and
          can see and change everything in this team.
        </>
      }
    >
      <JoinButton token={token} team={invite.team} />
    </Message>
  );
}

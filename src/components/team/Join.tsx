"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useState } from "react";
import { Message } from "@/components/Message";
import { Button } from "@/components/ui/button";
import { useLinkToken } from "@/components/useLinkToken";
import { openInvite, rememberInvite, type OpenInvite } from "@/lib/team";
import { JoinButton } from "./JoinButton";

/** Everything someone sees when they open an invite to manage a team. */
export function Join() {
  const token = useLinkToken();
  /** Without an invite, the last look couldn't reach the server. */
  const [seen, setSeen] = useState<{ token: string; invite?: OpenInvite }>();
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (token === undefined) return;
    let closed = false;
    openInvite(token)
      .catch(() => undefined)
      .then((invite) => !closed && setSeen({ token, invite }));
    return () => {
      closed = true;
    };
  }, [token, tries]);

  // Next.js keeps this page after they leave it to log in, and it would still say they hadn't.
  useLayoutEffect(() => () => setSeen(undefined), []);

  if (token === undefined || seen?.token !== token)
    return (
      <p role="status" className="py-24 text-center text-lg">
        Opening your invite…
      </p>
    );
  if (!seen.invite)
    return (
      <Message title="We can’t open your invite" text="Check your connection, then try again.">
        <Button
          size="lg"
          onClick={() => {
            setSeen(undefined);
            setTries(tries + 1);
          }}
        >
          Try again
        </Button>
      </Message>
    );

  const { team, email, runs } = seen.invite;
  if (!team)
    return (
      <Message
        title="This invite doesn’t work any more"
        text="Invites work once, for 7 days. Ask the manager who sent it for a new one."
      >
        <Button asChild size="lg">
          <Link href={email ? "/app" : "/login"}>{email ? "Go to your team" : "Go to log in"}</Link>
        </Button>
      </Message>
    );

  const title = `Help run ${team}`;
  if (!email)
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
  if (runs)
    return (
      <Message
        title={title}
        text={`You already run ${runs}, and for now each person can only run one team. To join this one, leave ${runs} first or use a different account.`}
      >
        <Button asChild size="lg" className="max-w-full">
          <Link href="/app">
            <span className="truncate">Go to {runs}</span>
          </Link>
        </Button>
      </Message>
    );
  return (
    <Message
      title={title}
      text={
        <>
          You’ll join as <strong className="font-semibold break-all">{email}</strong>, and can see
          and change everything in this team.
        </>
      }
    >
      <JoinButton token={token} team={team} />
    </Message>
  );
}

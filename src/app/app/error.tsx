"use client";

import { Message } from "@/components/Message";
import { Button } from "@/components/ui/button";

/** Most likely the database is asleep or out of reach, so trying again is the way forward. */
export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <Message
      title="We can’t open your rota"
      text="The server isn’t answering. Nothing has been lost."
    >
      <Button size="lg" onClick={() => retry()}>
        Try again
      </Button>
    </Message>
  );
}

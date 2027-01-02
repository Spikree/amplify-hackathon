"use client";

import { Message } from "@/components/Message";
import { Button } from "@/components/ui/button";
import { reset } from "@/demo/store";

/** The cafe is kept in this browser, so loading the page again could break it the same way. */
export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <main className="wrap">
      <Message title="The demo has stopped working" text="Resetting it puts the cafe back to how it was at the start.">
        <Button
          size="lg"
          onClick={() => {
            reset();
            retry();
          }}
        >
          Reset demo
        </Button>
      </Message>
    </main>
  );
}

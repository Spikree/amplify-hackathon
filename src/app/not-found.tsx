import type { Metadata } from "next";
import Link from "next/link";
import { Message } from "@/components/Message";
import { SiteHeader } from "@/components/SiteHeader";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found | Covered" };

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="wrap">
        <Message
          title="This page doesn’t exist"
          text="The link may be old, or the address has a typo in it."
        >
          <Button asChild size="lg">
            <Link href="/">Go to the home page</Link>
          </Button>
        </Message>
      </main>
    </>
  );
}

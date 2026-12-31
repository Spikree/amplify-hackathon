import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Logo } from "./Mark";

const pages = [
  { href: "/#how", label: "How it works" },
  { href: "/#rules", label: "The rules" },
  { href: "/demo", label: "Demo" },
];

/** The top bar on every page outside the dashboard. */
export function SiteHeader({
  prefetch,
  links = true,
  children,
}: {
  /** False on the demo, which makes no network calls once it has loaded. */
  prefetch?: false;
  /** False where they would lead someone away from what they're in the middle of. */
  links?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className="line-on-scroll sticky top-0 z-40 border-b bg-background">
      <div className="wrap flex h-17 items-center gap-8">
        <Link href="/" prefetch={prefetch} className="rounded-lg">
          <Logo />
        </Link>
        {links && (
          <>
            <nav aria-label="Main" className="hidden gap-6 font-semibold md:flex">
              {pages.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  prefetch={prefetch}
                  className="py-2 underline-offset-4 hover:underline"
                >
                  {label}
                </Link>
              ))}
            </nav>
            <nav aria-label="Account" className="ml-auto flex items-center gap-5 font-semibold">
              <Link
                href="/login"
                prefetch={prefetch}
                className="py-2 underline-offset-4 hover:underline"
              >
                Log in
              </Link>
              <Button asChild>
                <Link href="/signup" prefetch={prefetch}>
                  Sign up
                </Link>
              </Button>
            </nav>
          </>
        )}
        {children}
      </div>
    </header>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Logo } from "./Mark";

export const github = "https://github.com/Spikree";

const pages = [
  { href: "/#how", label: "How it works" },
  { href: "/#rules", label: "The rules" },
  { href: "/demo", label: "Demo" },
];

/** GitHub's own mark; lucide has no company logos. */
function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="size-6">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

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
            {/* Phones have no room for it here; the footer has the same link. */}
            <a
              href={github}
              aria-label="GitHub"
              className="-mr-5 ml-auto hidden rounded-lg p-2 hover:text-muted-foreground sm:block"
            >
              <GitHubMark />
            </a>
            <span aria-hidden="true" className="-mr-3 hidden h-7 w-px bg-border sm:block" />
            <nav
              aria-label="Account"
              className="ml-auto flex items-center gap-5 font-semibold sm:ml-0"
            >
              <Link
                href="/login"
                prefetch={prefetch}
                className="py-2 underline-offset-4 hover:underline max-sm:hidden"
              >
                Log in
              </Link>
              <Button asChild className="max-sm:hidden">
                <Link href="/signup" prefetch={prefetch}>
                  Sign up
                </Link>
              </Button>
              {/* Phones get one button. Signing up is on the page itself and in the footer. */}
              <Button asChild className="sm:hidden">
                <Link href="/login" prefetch={prefetch}>
                  Log in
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

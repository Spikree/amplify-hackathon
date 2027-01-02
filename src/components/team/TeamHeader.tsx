"use client";

import { LogOut } from "lucide-react";
import { usePathname } from "next/navigation";
import { startTransition } from "react";
import { AppLink, useApp } from "@/components/app/App";
import { Mark } from "@/components/Mark";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Manager } from "@/server/auth";
import { Face } from "./Face";

const pages = [
  { href: "/app", name: "Overview" },
  { href: "/app/rota", name: "Rota" },
  { href: "/app/staff", name: "Staff" },
  { href: "/app/skills", name: "Skills" },
  { href: "/app/managers", name: "Managers" },
  { href: "/app/settings", name: "Settings" },
];

/** The dashboard's top bar. On a phone the pages move to a second row, which scrolls sideways. */
export function TeamHeader({
  team,
  manager,
  onLeave,
}: {
  team: string;
  manager: Pick<Manager, "name" | "email">;
  /** Logs out, or leaves the demo. */
  onLeave: () => void | Promise<void>;
}) {
  const path = usePathname();
  const { address, isDemo } = useApp();
  return (
    <header className="z-40 border-b bg-background md:sticky md:top-0">
      <div className="wrap flex flex-wrap items-center gap-x-8 md:flex-nowrap">
        <AppLink href="/app" className="flex min-w-0 items-center gap-2.5 rounded-lg max-md:py-3">
          <Mark />
          <span className="max-w-56 truncate text-lg font-bold tracking-[-0.02em] md:max-w-36 lg:max-w-56">
            {team}
          </span>
        </AppLink>
        <nav
          aria-label="Main"
          className="-mx-5 w-[calc(100%+2.5rem)] overflow-x-auto px-5 [scrollbar-width:none] max-md:order-last sm:-mx-8 sm:w-[calc(100%+4rem)] sm:px-8 md:mx-0 md:w-auto md:px-0"
        >
          <ul className="flex gap-4 sm:gap-5 lg:gap-7">
            {pages.map(({ href, name }) => (
              <li key={href}>
                <AppLink
                  href={href}
                  aria-current={path === address(href) ? "page" : undefined}
                  className="flex h-12 items-center border-b-2 border-transparent font-semibold text-muted-foreground -outline-offset-2 transition-colors hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:text-foreground md:h-17"
                >
                  {name}
                </AppLink>
              </li>
            ))}
          </ul>
        </nav>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Your account"
            className="ml-auto shrink-0 cursor-pointer rounded-full"
          >
            <Face name={manager.name} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8} className="w-72">
            <div className="px-3 pt-2 pb-3 wrap-anywhere">
              <p className="font-semibold">{manager.name}</p>
              <p className="text-sm text-muted-foreground">{manager.email}</p>
            </div>
            <DropdownMenuItem onSelect={() => startTransition(() => onLeave())}>
              <LogOut />
              {isDemo ? "Leave the demo" : "Log out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

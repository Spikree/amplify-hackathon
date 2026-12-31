import Link from "next/link";
import { Suspense } from "react";
import { Mark } from "@/components/Mark";
import { logOut } from "@/lib/auth";
import { getManager } from "@/server/auth";

export default function Layout({ children }: LayoutProps<"/app">) {
  return (
    <div className="px-(--edge) pb-12 pt-5 lg:pt-7">
      <header className="flex items-center justify-between gap-4">
        <Link
          href="/app"
          className="inline-flex items-center gap-2.5 font-display text-xl sm:text-2xl"
        >
          <Mark className="size-8 sm:size-9" />
          Covered
        </Link>
        <Suspense>
          <LogOut />
        </Suspense>
      </header>
      <main>{children}</main>
    </div>
  );
}

/** Pages check the login themselves. A layout isn't run again on every visit, so it can't. */
async function LogOut() {
  const manager = await getManager();
  if (!manager) return null;
  return (
    <form action={logOut} className="flex min-w-0 items-center gap-4">
      <span className="hidden truncate text-base text-apron-soft sm:inline">{manager.email}</span>
      <button
        type="submit"
        className="min-h-11 shrink-0 cursor-pointer rounded-lg border-2 border-apron px-4 text-base font-bold transition-colors hover:bg-white"
      >
        Log out
      </button>
    </form>
  );
}

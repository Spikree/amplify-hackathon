import type { Metadata } from "next";
import Link from "next/link";
import { Demo } from "@/components/demo/Demo";
import { Mark } from "@/components/Mark";

export const metadata: Metadata = {
  title: "Try it | Covered",
  description: "Break a made-up cafe’s rota and watch it repair itself. No login needed.",
};

// Links don't prefetch here: once the page has loaded, the demo makes no network calls.
export default function Page() {
  return (
    <div className="px-(--edge) pb-12 pt-5 lg:pt-7">
      <header className="flex items-center justify-between gap-4">
        <Link
          href="/"
          prefetch={false}
          className="inline-flex items-center gap-2.5 font-display text-xl sm:text-2xl"
        >
          <Mark className="size-8 sm:size-9" />
          Covered
        </Link>
        <Link
          href="/signup"
          prefetch={false}
          className="rounded-lg bg-apron px-4 py-2 text-base font-bold text-white transition-colors hover:bg-apron-lift"
        >
          Sign up
        </Link>
      </header>
      <main>
        <h1 className="pt-8 font-display text-[clamp(2rem,9vw,2.75rem)] leading-[1.05] tracking-[-0.01em]">
          Break this rota
        </h1>
        <p className="max-w-[40rem] pb-6 pt-3 text-xl text-pretty">
          It’s 6am on Monday at a made-up cafe. Mark someone as out and the rota repairs itself.
        </p>
        <Demo />
        <p className="max-w-[46rem] pt-10 text-base text-pretty text-apron-soft">
          Every repair keeps to six rules: the right skill, no double booking, 11 hours’ rest,
          weekly hours, time away, and leaving started shifts alone. These are the app’s own rules,
          not legal advice. The people and phone numbers are made up, and nothing you do here is
          saved.
        </p>
      </main>
    </div>
  );
}

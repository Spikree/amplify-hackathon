import type { Metadata } from "next";
import { Demo } from "@/components/demo/Demo";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = {
  title: "Try it | Covered",
  description: "Break a made-up cafe’s rota and watch it repair itself. No login needed.",
};

// Links don't prefetch here: once the page has loaded, the demo makes no network calls.
export default function Page() {
  return (
    <div className="bg-primary [--wrap:80rem]">
      <div className="rounded-b-4xl bg-background">
        <SiteHeader prefetch={false} />
        <main className="wrap pt-8 pb-20 sm:pt-14 lg:pb-28">
          <h1 className="text-title">Break this rota</h1>
          <p className="max-w-[40rem] pt-3 pb-8 text-lg text-pretty text-muted-foreground">
            It’s 6am on Monday at a made-up cafe. Mark someone as out and the rota repairs itself.
          </p>
          <Demo />
          <p className="max-w-[46rem] pt-12 text-sm text-pretty text-muted-foreground">
            Every repair keeps to six rules: the right skill, no double booking, 11 hours’ rest,
            weekly hours, time away, and leaving started shifts alone. These are the app’s own
            rules, not legal advice. The people and phone numbers are made up, and nothing you do
            here is saved.
          </p>
        </main>
      </div>
      <SiteFooter prefetch={false} />
    </div>
  );
}

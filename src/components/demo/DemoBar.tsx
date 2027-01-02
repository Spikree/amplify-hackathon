import { Eye, RotateCcw, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppLink, useApp } from "@/components/app/App";
import { ConfirmDialog } from "@/components/team/parts";
import { Button } from "@/components/ui/button";
import type { Cafe } from "@/demo/cafe";
import type { PageName } from "@/demo/pages";
import { reset } from "@/demo/store";
import { clock, dayAt, dayNames, minutesInto, weekdayOf } from "@/rota/time";

/** "6am on Monday" */
function timeWords(now: number, zone: string) {
  const day = dayAt(now, zone);
  return `${clock(minutesInto(day, now, zone))} on ${dayNames[weekdayOf(day)]}`;
}

/** The strip above everything, for what's only in the demo. Nothing below it is made up for the demo. */
export function DemoBar({ page, seen }: { page?: PageName; seen?: { cafe: Cafe; now: number } | null }) {
  const { router } = useApp();
  const [asking, setAsking] = useState(false);
  const time = seen ? timeWords(seen.now, seen.cafe.team.timezone) : "6am on Monday";
  const link = seen?.cafe.staff.find(({ active, link }) => active && link)?.link;
  return (
    <div className={`on-ink ${page === "me" || page === "join" ? "" : "[--wrap:100rem]"}`}>
      <div className="wrap flex flex-wrap items-center gap-x-6 py-1.5 text-sm">
        <p className="min-w-0 flex-1 basis-80 max-sm:pt-1.5">
          {page === "me" ? (
            "This is all your staff see: just their own shifts."
          ) : (
            <>
              It’s {time} at a made-up cafe.{" "}
              <span className="max-sm:hidden">Change anything you like: it stays in your browser.</span>
            </>
          )}
        </p>
        <div className={`-mx-3 flex ${seen ? "" : "invisible"}`}>
          {page === "me" ? (
            <Button asChild variant="ghost" size="sm" className="px-3">
              <AppLink href="/app/rota">
                <Undo2 /> Back to the rota
              </AppLink>
            </Button>
          ) : (
            <>
              {link && (
                <Button asChild variant="ghost" size="sm" className="px-3">
                  <AppLink href={`/me#${link.token}`}>
                    <Eye /> What staff see
                  </AppLink>
                </Button>
              )}
              <Button variant="ghost" size="sm" className="px-3" onClick={() => setAsking(true)}>
                <RotateCcw /> Reset demo
              </Button>
            </>
          )}
        </div>
      </div>
      {asking && (
        <ConfirmDialog
          title="Reset the demo?"
          description="The cafe goes back to how it was at the start, and your changes are gone."
          confirm="Reset"
          change={async () => {
            reset();
            return { ok: true };
          }}
          onClose={(done) => {
            setAsking(false);
            if (!done) return;
            // Without the week in the address, which might be from before.
            router.replace(page ? `/app/${page}` : "/app");
            toast.success("Demo reset");
          }}
        />
      )}
    </div>
  );
}

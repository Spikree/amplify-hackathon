import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/team/PageHeader";
import { Button } from "@/components/ui/button";
import { addDays, dateWords } from "@/rota/time";

export const linkTo = (week: string) => `/app/rota?week=${week}`;

/** Which week it is, with links to the others. The buttons passed in are what can be done to it. */
export function WeekHeader({ week, thisWeek, children }: { week: string; thisWeek: string; children?: ReactNode }) {
  return (
    <PageHeader title="Rota" description={dateWords(week, addDays(week, 6))}>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="icon">
          <Link href={linkTo(addDays(week, -7))} aria-label="Week before">
            <ChevronLeft />
          </Link>
        </Button>
        <Button asChild variant="secondary" size="icon">
          <Link href={linkTo(addDays(week, 7))} aria-label="Week after">
            <ChevronRight />
          </Link>
        </Button>
        {week !== thisWeek && (
          <Button asChild variant="secondary">
            <Link href="/app/rota">This week</Link>
          </Button>
        )}
        {children}
      </div>
    </PageHeader>
  );
}

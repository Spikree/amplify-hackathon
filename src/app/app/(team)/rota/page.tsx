import type { Metadata } from "next";
import { Suspense } from "react";
import { RotaWeek } from "@/components/rota/RotaWeek";
import { Loading } from "@/components/team/Loading";
import { chooseWeek, getRota, rotaTeam } from "@/server/rota";
import { requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Rota | Covered" };

export default function Page({ searchParams }: PageProps<"/app/rota">) {
  return (
    <Suspense fallback={<Loading title="Rota" />}>
      <Rota searchParams={searchParams} />
    </Suspense>
  );
}

async function Rota({ searchParams }: Pick<PageProps<"/app/rota">, "searchParams">) {
  const { week: asked } = await searchParams;
  const team = rotaTeam(await requireTeam());
  const when = chooseWeek(asked, team.zone);
  const { shifts } = await getRota(when.week);
  return <RotaWeek key={when.week} team={team} shifts={shifts} {...when} />;
}

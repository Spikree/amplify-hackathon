import type { Metadata } from "next";
import { Suspense } from "react";
import { RotaPage } from "@/components/rota/RotaPage";
import { Loading } from "@/components/team/Loading";
import { weeksOf } from "@/repair/saved";
import { chooseWeek, repairsOut, rotaPage } from "@/rota/page";
import { getLeftEmpty, getOpenRepair } from "@/server/repairs";
import { getRota } from "@/server/rota";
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
  const [{ week, out }, saved, repair] = await Promise.all([searchParams, requireTeam(), getOpenRepair()]);
  const when = chooseWeek(week, saved.timezone);
  const [rota, left] = await Promise.all([
    getRota(when.week, repair ? weeksOf(repair, saved.timezone) : []),
    getLeftEmpty(repairsOut(saved)),
  ]);
  return <RotaPage key={when.week} {...rotaPage({ saved, when, rota, repair, left })} startOut={out !== undefined} />;
}

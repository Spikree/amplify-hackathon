import type { Metadata } from "next";
import { Suspense } from "react";
import { RotaPage } from "@/components/rota/RotaPage";
import { Loading } from "@/components/team/Loading";
import { weeksOf } from "@/repair/saved";
import { parseRange } from "@/rota/time";
import { getLeftEmpty, getOpenRepair } from "@/server/repairs";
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
  const [{ week: asked, out: startOut }, saved, repair] = await Promise.all([searchParams, requireTeam(), getOpenRepair()]);
  const team = rotaTeam(saved);
  const when = chooseWeek(asked, team.zone);
  const out = saved.staff.flatMap((person) => person.absences.map((absence) => ({ ...absence, staffId: person.id })));
  const [{ shifts, versions }, left] = await Promise.all([
    getRota(when.week, repair ? weeksOf(repair, team.zone) : []),
    getLeftEmpty(out.map(({ incident_id }) => incident_id)),
  ]);
  // Phone numbers and emails only go to the browser when there's someone to call.
  const contacts = () => Object.fromEntries(saved.staff.map(({ id, phone, email }) => [id, { phone, email }]));
  return (
    <RotaPage
      key={when.week}
      team={team}
      shifts={shifts}
      {...when}
      absences={out.map(({ id, staffId, during }) => ({ id, staffId, range: parseRange(during) }))}
      left={left}
      open={repair ? { repair, versions, contacts: contacts() } : undefined}
      startOut={startOut !== undefined}
    />
  );
}

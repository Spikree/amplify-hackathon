import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/team/Loading";
import { OpeningHoursForm } from "@/components/team/OpeningHoursForm";
import { PageHeader } from "@/components/team/PageHeader";
import { TeamForm } from "@/components/team/TeamForm";
import { Tray } from "@/components/Tray";
import { requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Settings | Covered" };

export default function Page() {
  return (
    <Suspense fallback={<Loading title="Settings" />}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  const team = await requireTeam();
  return (
    <>
      <PageHeader title="Settings" description="Repairs always follow these limits." />
      <Tray className="max-w-3xl">
        <TeamForm team={team} zones={Intl.supportedValuesOf("timeZone")} />
      </Tray>
      <Tray
        title="Opening hours"
        note="The rota tells you if nobody is working while you’re open."
        className="mt-6 max-w-3xl"
      >
        <OpeningHoursForm hours={team.opening_hours} />
      </Tray>
    </>
  );
}

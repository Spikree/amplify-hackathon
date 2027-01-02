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
    // The forms are narrow, so a quarter of the spare space goes on their left.
    <div className="ml-[max(0px,(100%-48rem)/4)] max-w-3xl">
      <Suspense fallback={<Loading title="Settings" />}>
        <Settings />
      </Suspense>
    </div>
  );
}

async function Settings() {
  const team = await requireTeam();
  return (
    <>
      <PageHeader title="Settings" description="Repairs always follow these limits." />
      <Tray>
        <TeamForm team={team} zones={Intl.supportedValuesOf("timeZone")} />
      </Tray>
      <Tray
        title="Opening hours"
        note="The rota tells you if nobody is working while you’re open."
        className="mt-6"
      >
        <OpeningHoursForm hours={team.opening_hours} />
      </Tray>
    </>
  );
}

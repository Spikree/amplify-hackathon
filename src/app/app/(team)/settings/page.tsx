import type { Metadata } from "next";
import { PageHeader } from "@/components/team/PageHeader";
import { TeamForm } from "@/components/team/TeamForm";
import { requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Settings | Covered" };

export default async function Page() {
  const team = await requireTeam();
  return (
    <>
      <PageHeader title="Settings" description="Repairs always follow these limits." />
      <div className="max-w-2xl rounded-xl bg-card shadow-card p-5 sm:p-7">
        <TeamForm team={team} zones={Intl.supportedValuesOf("timeZone")} />
      </div>
    </>
  );
}

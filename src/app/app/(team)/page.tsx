import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/team/Loading";
import { Overview } from "@/components/team/Overview";
import { getOpenRepair, getPastRepairs } from "@/server/repairs";
import { requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Overview | Covered" };

export default function Page() {
  return (
    <Suspense fallback={<Loading title="Overview" />}>
      <Saved />
    </Suspense>
  );
}

async function Saved() {
  const [team, open, past] = await Promise.all([requireTeam(), getOpenRepair(), getPastRepairs()]);
  return <Overview team={team} open={open} past={past} />;
}

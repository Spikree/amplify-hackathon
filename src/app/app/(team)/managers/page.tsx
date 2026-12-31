import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/team/Loading";
import { ManagersTable } from "@/components/team/ManagersTable";
import { requireManager } from "@/server/auth";
import { getTeamManagers, requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Managers | Covered" };

export default function Page() {
  return (
    <Suspense fallback={<Loading title="Managers" />}>
      <Managers />
    </Suspense>
  );
}

async function Managers() {
  const [{ id }, team, managers] = await Promise.all([
    requireManager(),
    requireTeam(),
    getTeamManagers(),
  ]);
  return <ManagersTable managers={managers} invites={team.team_invites} you={id} />;
}

import type { Metadata } from "next";
import { ManagersTable } from "@/components/team/ManagersTable";
import { requireManager } from "@/server/auth";
import { getTeamManagers, requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Managers | Covered" };

export default async function Page() {
  const [{ id }, team, managers] = await Promise.all([
    requireManager(),
    requireTeam(),
    getTeamManagers(),
  ]);
  return <ManagersTable managers={managers} invites={team.team_invites} you={id} />;
}

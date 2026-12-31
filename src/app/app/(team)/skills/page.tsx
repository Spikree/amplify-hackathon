import type { Metadata } from "next";
import { SkillsTable } from "@/components/team/SkillsTable";
import { requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Skills | Covered" };

export default async function Page() {
  return <SkillsTable team={await requireTeam()} />;
}

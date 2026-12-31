import type { Metadata } from "next";
import { StaffTable } from "@/components/team/StaffTable";
import { requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Staff | Covered" };

export default async function Page() {
  return <StaffTable team={await requireTeam()} />;
}

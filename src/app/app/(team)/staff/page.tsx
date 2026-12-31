import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/team/Loading";
import { StaffTable } from "@/components/team/StaffTable";
import { requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Staff | Covered" };

export default function Page() {
  return (
    <Suspense fallback={<Loading title="Staff" />}>
      <Staff />
    </Suspense>
  );
}

async function Staff() {
  return <StaffTable team={await requireTeam()} />;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/team/Loading";
import { SkillsTable } from "@/components/team/SkillsTable";
import { requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Skills | Covered" };

export default function Page() {
  return (
    <Suspense fallback={<Loading title="Skills" />}>
      <Skills />
    </Suspense>
  );
}

async function Skills() {
  return <SkillsTable team={await requireTeam()} />;
}

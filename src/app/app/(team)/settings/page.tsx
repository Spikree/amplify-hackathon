import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/team/Loading";
import { Narrow, Settings } from "@/components/team/Settings";
import { requireTeam } from "@/server/team";

export const metadata: Metadata = { title: "Settings | Covered" };

export default function Page() {
  return (
    <Narrow>
      <Suspense fallback={<Loading title="Settings" />}>
        <Saved />
      </Suspense>
    </Narrow>
  );
}

async function Saved() {
  return <Settings team={await requireTeam()} zones={Intl.supportedValuesOf("timeZone")} />;
}

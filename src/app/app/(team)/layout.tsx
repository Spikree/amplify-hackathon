import { Suspense } from "react";
import { TeamHeader } from "@/components/team/TeamHeader";
import { Toaster } from "@/components/ui/sonner";
import { requireManager } from "@/server/auth";
import { requireTeam } from "@/server/team";

export default function Layout({ children }: LayoutProps<"/app">) {
  return (
    <div className="[--wrap:100rem]">
      <Suspense fallback={<div className="h-27 border-b md:h-17" />}>
        <Header />
      </Suspense>
      <main className="wrap pt-8 pb-20 sm:pt-14">{children}</main>
      <Toaster position="bottom-right" />
    </div>
  );
}

/** Pages check the login themselves. A layout isn't run again on every visit, so it can't. */
async function Header() {
  const [manager, team] = await Promise.all([requireManager(), requireTeam()]);
  return <TeamHeader team={team.name} manager={manager} />;
}

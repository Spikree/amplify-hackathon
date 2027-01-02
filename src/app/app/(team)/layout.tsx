import { Suspense } from "react";
import { ServerApp } from "@/components/app/ServerApp";
import { NoHeader, Shell } from "@/components/app/Shell";
import { TeamHeader } from "@/components/team/TeamHeader";
import { logOut } from "@/lib/auth";
import { requireManager } from "@/server/auth";
import { requireTeam } from "@/server/team";

export default function Layout({ children }: LayoutProps<"/app">) {
  return (
    <ServerApp>
      <Shell
        header={
          <Suspense fallback={<NoHeader />}>
            <Header />
          </Suspense>
        }
      >
        {children}
      </Shell>
    </ServerApp>
  );
}

/** Pages check the login themselves. A layout isn't run again on every visit, so it can't. */
async function Header() {
  const [manager, team] = await Promise.all([requireManager(), requireTeam()]);
  return <TeamHeader team={team.name} manager={manager} onLeave={logOut} />;
}

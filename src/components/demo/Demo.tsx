"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AppLink } from "@/components/app/App";
import { NoHeader, Shell } from "@/components/app/Shell";
import { MyShifts } from "@/components/me/MyShifts";
import { Message } from "@/components/Message";
import { RotaPage } from "@/components/rota/RotaPage";
import { SiteHeader } from "@/components/SiteHeader";
import { Loading } from "@/components/team/Loading";
import { ManagersTable } from "@/components/team/ManagersTable";
import { Overview } from "@/components/team/Overview";
import { Narrow, Settings } from "@/components/team/Settings";
import { SkillsTable } from "@/components/team/SkillsTable";
import { StaffTable } from "@/components/team/StaffTable";
import { TeamHeader } from "@/components/team/TeamHeader";
import { Button } from "@/components/ui/button";
import type { Cafe } from "@/demo/cafe";
import { pages, titleOf, type PageName } from "@/demo/pages";
import { getLeftEmpty, getOpenRepair, getPastRepairs, getRota, getTeam } from "@/demo/read";
import { getMyShifts, look, subscribe } from "@/demo/store";
import { weeksOf } from "@/repair/saved";
import { chooseWeek, repairsOut, rotaPage } from "@/rota/page";
import { addDays } from "@/rota/time";
import type { Team } from "@/server/team";
import { DemoApp, useWorkers } from "./DemoApp";
import { DemoBar } from "./DemoBar";
import { Tip, type TipName } from "./Tip";

/**
 * The whole app, for anyone who wants to try it. These are the app's own pages, so whatever
 * changes there changes here too. Only where things are saved is different: see DemoApp.
 */
export function Demo() {
  /** Nothing until the page is running in a browser, which is where the cafe is kept. */
  const seen = useSyncExternalStore(subscribe, look, () => null);
  const page = (usePathname().split("/")[2] ?? "") as PageName;
  useWorkers();
  useEffect(() => {
    document.title = titleOf(page);
  }, [page]);

  return (
    <DemoApp>
      <DemoBar page={page} seen={seen} />
      {/* Next.js would say this, but it doesn't change these pages. */}
      <p role="status" className="sr-only">
        {pages[page]}
      </p>
      {page === "me" || page === "join" ? (
        <>
          <SiteHeader prefetch={false} links={false} />
          <main className="wrap">{page === "me" ? <MyShifts getShifts={getMyShifts} /> : <Join />}</main>
        </>
      ) : (
        <Shell header={seen ? <Header cafe={seen.cafe} /> : <NoHeader />}>
          {/* A reset starts every page again. */}
          {seen ? <Page key={seen.cafe.madeAt} page={page} {...seen} /> : <Loading title={pages[page]} />}
        </Shell>
      )}
    </DemoApp>
  );
}

/** Shows as soon as someone presses a link to the demo, while the page is on the way. */
export const DemoLoading = () => (
  <DemoApp>
    <DemoBar />
    <Shell header={<NoHeader />}>
      <Loading title="Demo" />
    </Shell>
  </DemoApp>
);

function Header({ cafe: { team, managers, you } }: { cafe: Cafe }) {
  const router = useRouter();
  return (
    <TeamHeader
      team={team.name}
      manager={managers.find(({ user_id }) => user_id === you)!}
      onLeave={() => router.push("/")}
    />
  );
}

/** One of the manager's pages, given the same things that the real one gets from the server. */
function Page({ page, cafe, now }: { page: Exclude<PageName, "me" | "join">; cafe: Cafe; now: number }) {
  const team = useMemo(() => getTeam(cafe, now), [cafe, now]);
  if (page === "rota") return <Rota cafe={cafe} now={now} team={team} />;
  if (page === "settings")
    return (
      <Narrow>
        <Tip name="settings" closed={cafe.closedTips} />
        <Settings team={team} zones={Intl.supportedValuesOf("timeZone")} />
      </Narrow>
    );
  return (
    <>
      <Tip name={page || "overview"} closed={cafe.closedTips} />
      {page === "" && <Overview team={team} open={getOpenRepair(cafe, now)} past={getPastRepairs(cafe)} />}
      {page === "staff" && <StaffTable team={team} />}
      {page === "skills" && <SkillsTable team={team} />}
      {page === "managers" && <ManagersTable managers={cafe.managers} invites={team.team_invites} you={cafe.you} />}
    </>
  );
}

function Rota({ cafe, now, team }: { cafe: Cafe; now: number; team: Team }) {
  const search = useSearchParams();
  const asked = search.get("week");
  const shown = useMemo(() => {
    const when = chooseWeek(asked, team.timezone, now);
    const repair = getOpenRepair(cafe, now);
    return rotaPage({
      saved: team,
      when,
      rota: getRota(cafe, when.week, repair ? weeksOf(repair, team.timezone) : []),
      repair,
      left: getLeftEmpty(cafe, repairsOut(team)),
    });
  }, [asked, cafe, now, team]);

  const { week, thisWeek, open } = shown;
  const tip: TipName | undefined =
    open && weeksOf(open.repair, team.timezone).includes(week)
      ? "cover"
      : week === thisWeek
        ? "rota"
        : week === addDays(thisWeek, 7)
          ? "next"
          : undefined;
  return (
    <>
      <Tip name={tip} closed={cafe.closedTips} />
      <RotaPage key={week} {...shown} startOut={search.has("out")} />
    </>
  );
}

/** Where an invite opens. Nobody can really join, so it says what would happen. */
const Join = () => (
  <Message
    title="A new manager would join here"
    text="In the app, whoever you invite opens this link and signs up. Then they can see and change everything you can."
  >
    <Button asChild size="lg">
      <AppLink href="/app/managers">Back to Managers</AppLink>
    </Button>
  </Message>
);

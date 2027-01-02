"use client";

import type { ReactNode } from "react";
import { useApp } from "@/components/app/App";
import { Tray } from "@/components/Tray";
import type { Team } from "@/server/team";
import { OpeningHoursForm } from "./OpeningHoursForm";
import { PageHeader } from "./PageHeader";
import { TeamForm } from "./TeamForm";

/** The forms are narrow, so a quarter of the spare space goes on their left. */
export const Narrow = ({ children }: { children: ReactNode }) => (
  <div className="ml-[max(0px,(100%-48rem)/4)] max-w-3xl">{children}</div>
);

export function Settings({ team, zones }: { team: Team; zones: string[] }) {
  const { actions } = useApp();
  return (
    <>
      <PageHeader title="Settings" description="Repairs always follow these limits." />
      <Tray>
        <TeamForm team={team} zones={zones} change={actions.saveTeam} />
      </Tray>
      <Tray
        title="Opening hours"
        note="The rota tells you if nobody is working while you’re open."
        className="mt-6"
      >
        <OpeningHoursForm hours={team.opening_hours} />
      </Tray>
    </>
  );
}

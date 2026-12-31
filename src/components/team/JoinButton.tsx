"use client";

import { Button } from "@/components/ui/button";
import { joinTeam } from "@/lib/team";
import { Problem } from "./parts";
import { useSave } from "./useSave";

export function JoinButton({ token, team }: { token: string; team: string }) {
  const { busy, problem, save } = useSave();
  return (
    <div className="grid max-w-full justify-items-center gap-4">
      <Problem>{problem}</Problem>
      <Button
        size="lg"
        disabled={busy}
        onClick={() => save(() => joinTeam(token))}
        className="max-w-full"
      >
        <span className="truncate">{busy ? "Joining…" : `Join ${team}`}</span>
      </Button>
    </div>
  );
}

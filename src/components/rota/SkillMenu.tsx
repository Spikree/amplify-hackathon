"use client";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { skillChoices, type Plan } from "@/rota/edit";
import type { RotaTeam } from "@/rota/week";
import type { Id } from "@/solver/types";
import { Target, type Point } from "./Carry";
import { colourOf } from "./colours";

/** Asks which skill a new shift needs, right where it was put. */
export function SkillMenu({
  team,
  staffId,
  plan,
  box,
  at,
  onChoose,
  onMore,
  onClose,
}: {
  team: RotaTeam;
  /** Whoever the shift is for, so only their skills are offered. */
  staffId?: Id;
  plan: Plan;
  /** Where the new shift is marked. */
  box: HTMLElement;
  at: Point;
  onChoose: (skillId: Id) => void;
  /** Opens the whole form instead. */
  onMore: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <Target plan={plan} box={box} />
      <DropdownMenu open onOpenChange={(open) => !open && onClose()}>
        <DropdownMenuTrigger
          aria-label="Skill needed"
          className="pointer-events-none fixed size-0"
          style={{ left: at.x, top: at.y }}
        />
        <DropdownMenuContent align="start" className="w-60" onCloseAutoFocus={(event) => event.preventDefault()}>
          <DropdownMenuLabel>Skill needed</DropdownMenuLabel>
          {skillChoices(team, staffId).map(({ id, name }) => (
            <DropdownMenuItem key={id} onSelect={() => onChoose(id)}>
              <span className={`size-4 shrink-0 rounded ${colourOf(team, id)}`} />
              <span className="min-w-0 wrap-anywhere">{name}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onMore}>More options…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

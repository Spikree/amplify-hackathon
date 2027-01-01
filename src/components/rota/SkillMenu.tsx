"use client";

import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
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

/** Asks which skills a new shift needs, right where it was put. */
export function SkillMenu({
  team,
  staffId,
  usual,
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
  /** What the last new shift needed. These start off ticked. */
  usual: Id[];
  plan: Plan;
  /** Where the new shift is marked. */
  box: HTMLElement;
  at: Point;
  onChoose: (skillIds: Id[]) => void;
  /** Opens the whole form instead. */
  onMore: () => void;
  onClose: () => void;
}) {
  const choices = skillChoices(team, staffId);
  const [chosen, setChosen] = useState(() => choices.flatMap(({ id }) => (usual.includes(id) ? id : [])));
  return (
    <>
      <Target plan={plan} box={box} />
      <DropdownMenu open onOpenChange={(open) => !open && onClose()}>
        <DropdownMenuTrigger
          aria-label="Skills needed"
          className="pointer-events-none fixed size-0"
          style={{ left: at.x, top: at.y }}
        />
        <DropdownMenuContent align="start" className="w-60" onCloseAutoFocus={(event) => event.preventDefault()}>
          <DropdownMenuLabel>Skills needed</DropdownMenuLabel>
          <div className="max-h-60 overflow-y-auto">
            {choices.map(({ id, name }) => (
              <DropdownMenuCheckboxItem
                key={id}
                checked={chosen.includes(id)}
                onCheckedChange={(on) => setChosen(on ? [...chosen, id] : chosen.filter((other) => other !== id))}
                // More than one can be ticked, so it stays open.
                onSelect={(event) => event.preventDefault()}
              >
                <span className={`size-4 shrink-0 rounded ${colourOf(team, id)}`} />
                <span className="min-w-0 wrap-anywhere">{name}</span>
              </DropdownMenuCheckboxItem>
            ))}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!chosen.length} className="font-semibold" onSelect={() => onChoose(chosen)}>
            Add shift
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onMore}>More options…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

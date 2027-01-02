import { ArrowLeft, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useApp } from "@/components/app/App";
import { Face } from "@/components/team/Face";
import { Problem } from "@/components/team/parts";
import { useSave } from "@/components/team/useSave";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { OutInput } from "@/lib/repairs";
import type { Absence } from "@/repair/saved";
import { teamVoice } from "@/repair/team";
import { dayNames } from "@/rota/time";
import { groupBy, placeShifts, type PlacedShift, type RotaShift, type RotaTeam } from "@/rota/week";
import { overlaps } from "@/solver/rules";
import type { Id } from "@/solver/types";

/** Search only appears once a list is longer than this. */
const LONG_LIST = 10;
type Length = OutInput["length"];

/** Marks someone as out, for one shift, a day, or the rest of the week. It never asks why. */
export function OutDialog({
  team,
  week,
  shifts,
  out,
  now,
  among,
  onClose,
}: {
  team: RotaTeam;
  week: string;
  shifts: RotaShift[];
  /** Anyone already marked as out. */
  out: Absence[];
  now: number;
  /** The places on one shift, if it was opened from there. */
  among?: Id[];
  /** `outFor` is the shift that was picked, once it's saved. */
  onClose: (outFor?: PlacedShift) => void;
}) {
  const { actions } = useApp();
  const { busy, problem, save, clear } = useSave();
  const [search, setSearch] = useState("");
  const { people, shiftName } = useMemo(() => {
    const placed = placeShifts(shifts, week, team.zone);
    /** What people still have to work, this week and the next. */
    const left = placed
      .filter(
        (shift) =>
          shift.staffId &&
          shift.week >= week &&
          shift.start > now &&
          !out.some(({ staffId, range }) => staffId === shift.staffId && overlaps(range, shift)),
      )
      .sort((a, b) => a.start - b.start);
    const voice = teamVoice(team, week, placed);
    const people = groupBy(left, ({ staffId }) => staffId!)
      .filter((own) => !among || own.some(({ id }) => among.includes(id)))
      // Whoever is working soonest comes first.
      .map((own) => ({ own, name: voice.nameOf(own[0].staffId!) }))
      .sort((a, b) => a.own[0].start - b.own[0].start || a.name.localeCompare(b.name));
    return { people, ...voice };
  }, [shifts, week, team, now, out, among]);

  const first = (own: { id: Id }[]) => (own.find(({ id }) => among?.includes(id)) ?? own[0]).id;
  const [shiftId, setShiftId] = useState(people.length === 1 && among ? first(people[0].own) : undefined);
  const [length, setLength] = useState<Length>("shift");
  const { own, name } = people.find(({ own }) => own.some(({ id }) => id === shiftId)) ?? { own: [], name: "" };
  const shift = own.find(({ id }) => id === shiftId);

  const wanted = search.trim().toLowerCase();
  const shown = people.filter(({ name }) => name.toLowerCase().includes(wanted));
  const lengths: { value: Length; label: string }[] = [
    { value: "shift", label: "Just this shift" },
    { value: "day", label: `All day ${dayNames[(((shift?.day ?? 0) % 7) + 7) % 7]}` },
    { value: "week", label: "The rest of that week" },
  ];
  const choice =
    "flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-4 py-2 leading-snug transition-colors hover:border-foreground has-checked:border-foreground has-checked:bg-muted";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex max-h-[90svh] flex-col gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          // On a phone, starting in the search box would cover the list with a keyboard.
          if (!window.matchMedia("(pointer: coarse)").matches) return;
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader className="p-6 pr-18 pb-5">
          <DialogTitle className="wrap-anywhere">{shift ? `${name}’s out` : "Who’s out?"}</DialogTitle>
          <DialogDescription>We never ask why.</DialogDescription>
        </DialogHeader>
        {shift ? (
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              save(
                () => actions.markOut({ staffId: shift.staffId!, shiftId: shift.id, length }),
                () => onClose(shift),
              );
            }}
          >
            <div className="grid min-h-0 content-start gap-6 overflow-y-auto px-6 pt-1 pb-6">
              <fieldset>
                <legend className="font-semibold">Which shift?</legend>
                <div className="grid gap-2 pt-2">
                  {own.map(({ id }) => (
                    <label key={id} className={choice}>
                      <input
                        type="radio"
                        name="shift"
                        checked={id === shiftId}
                        onChange={() => setShiftId(id)}
                        className="size-5 shrink-0 accent-foreground"
                      />
                      <span className="min-w-0 wrap-anywhere">{shiftName(id)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="font-semibold">For how long?</legend>
                <div className="grid grid-cols-3 gap-2 pt-2">
                  {lengths.map(({ value, label }) => (
                    <label
                      key={value}
                      className="relative flex min-h-14 cursor-pointer items-center justify-center rounded-2xl bg-secondary px-2 py-2 text-center text-sm leading-tight font-semibold transition-colors hover:bg-foreground/15 has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
                    >
                      <input
                        type="radio"
                        name="length"
                        checked={length === value}
                        onChange={() => setLength(value)}
                        className="sr-only"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            <div className="grid gap-3 border-t p-6">
              <Problem>{problem}</Problem>
              <Button type="submit" size="lg" disabled={busy}>
                {busy ? "Saving…" : "Find cover"}
              </Button>
              {people.length > 1 && (
                <Button
                  type="button"
                  size="lg"
                  variant="secondary"
                  onClick={() => {
                    clear();
                    setShiftId(undefined);
                  }}
                >
                  <ArrowLeft /> Someone else
                </Button>
              )}
            </div>
          </form>
        ) : (
          <>
            {people.length > LONG_LIST && (
              <div className="relative mx-6 mb-3">
                <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label="Search people"
                  placeholder="Search people"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="rounded-full border-transparent bg-muted pl-11"
                />
              </div>
            )}
            <ul className="min-h-0 overflow-y-auto border-t py-2">
              {shown.map(({ own, name }) => (
                <li key={own[0].staffId}>
                  <button
                    type="button"
                    onClick={() => setShiftId(first(own))}
                    className="flex w-full cursor-pointer items-center gap-3 px-6 py-2.5 text-left leading-snug -outline-offset-3 transition-colors hover:bg-accent"
                  >
                    <Face name={name} />
                    <span className="min-w-0">
                      <span className="block font-semibold wrap-anywhere">{name}</span>
                      <span className="block text-sm wrap-anywhere text-muted-foreground">
                        {shiftName(first(own))}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {!shown.length && (
                <li className="px-6 py-4">
                  {people.length ? "Nobody matches. Try another name." : "Nobody has any shifts left this week or next."}
                </li>
              )}
            </ul>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

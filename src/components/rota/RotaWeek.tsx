"use client";

import { CalendarX2, Plus, Wrench } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { peopleOut, type Need } from "@/components/repair/CallOff";
import { Face } from "@/components/team/Face";
import { tryChange } from "@/components/team/useSave";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { changeShifts } from "@/lib/rota";
import { whoIsOut, type Absence, type LeftEmpty } from "@/repair/saved";
import { namesOf, teamVoice } from "@/repair/team";
import {
  applyChanges,
  copyDay,
  fitsFor,
  minutesByPerson,
  onItsDay,
  planFor,
  planNew,
  shiftWith,
  shiftWords,
  slotAt,
  undoOf,
  type Change,
  type Held,
  type Place,
  type Plan,
  type Spot,
} from "@/rota/edit";
import { addDays, DAY, dayNames, hoursWords, minutesInto } from "@/rota/time";
import {
  findProblems,
  groupBy,
  inHours,
  list,
  placeShifts,
  skillNames,
  type PlacedShift,
  type Problem,
  type RotaShift,
  type RotaTeam,
} from "@/rota/week";
import { overlaps } from "@/solver/rules";
import type { Id } from "@/solver/types";
import { Attention, NothingYet } from "./Attention";
import { Carry, isFinger, listenForHolds, pickUp, startDrag, timeAt, type Drag, type Point } from "./Carry";
import { ShiftSheet, type NewShift } from "./ShiftSheet";
import { SkillMenu } from "./SkillMenu";
import { TeamPanel } from "./TeamPanel";
import { WeekChart } from "./WeekChart";
import { WeekHeader } from "./WeekHeader";

/** A name picked with a click, to put on shifts one press at a time. */
type Picked = { held: Held & { kind: "person" }; skillIds?: Id[] };
/** Something ready to do, and where. `plan` is asked again once there are skills. */
type Doing = {
  plan: (skillIds?: Id[]) => Plan | null;
  box: HTMLElement;
  at: Point;
  /** Whoever it's for, if it's for one person. */
  staffId?: Id;
};

/** A week that can be changed by hand, or only read once it's over. */
export function RotaWeek({
  team,
  week,
  thisWeek,
  today,
  day,
  onDay: setDay,
  shifts,
  now: time,
  buttons,
  onOut,
  onFindCover,
  absences,
  left,
  onNeed,
  notice,
}: {
  team: RotaTeam;
  week: string;
  thisWeek: string;
  /** Monday is 0. Left out unless it's this week. */
  today?: number;
  /** The day that narrow screens show. */
  day: number;
  onDay: (day: number) => void;
  /** This week's shifts, and the weeks on either side. */
  shifts: RotaShift[];
  now: number;
  /** Go in the header, before "Add shifts". */
  buttons: ReactNode;
  /** Someone on one of these places is out. */
  onOut: (placeIds: Id[]) => void;
  /** These places need someone: they're empty, or whoever is on them can't work then. */
  onFindCover: (placeIds: Id[]) => void;
  /** Everyone who is out, and the shifts that were left empty. */
  absences: Absence[];
  left: LeftEmpty[];
  /** Someone who was out can come in after all. */
  onNeed: (need: Need) => void;
  /** Goes above the week. */
  notice?: ReactNode;
}) {
  const router = useRouter();
  const over = week < thisWeek;

  // ---------- Changing the week ----------

  // Changes show straight away. If one can't be saved, the week goes back to how it was.
  const saved = useMemo(() => placeShifts(shifts, week, team.zone), [shifts, week, team.zone]);
  const [placed, showNow] = useOptimistic(saved, (shifts, changes: Change[]) =>
    applyChanges({ week, team, shifts }, changes),
  );
  const [saving, startSaving] = useTransition();
  /** Everything done since the page was opened, so it can be undone. */
  const [done, setDone] = useState<Change[][]>([]);
  /** Places that were only made for whoever is on them. They go when that person does. */
  const [extras, setExtras] = useState<Set<Id>>(new Set());
  /** What the last new shift needed, because the next one often needs the same. */
  const [usual, setUsual] = useState<Id[]>([]);
  const [landed, setLanded] = useState<Set<Id>>(new Set());
  /** What just happened, for anyone who can't see it. */
  const [said, setSaid] = useState("");

  const now = { week, team, shifts: placed };
  const own = placed.filter((shift) => shift.week === week);
  const outs = over ? new Map<Id, Absence[]>() : whoIsOut(own, absences, left);
  const nameOf = namesOf(team.staff);
  const problems = over ? [] : findProblems({ ...now, now: time });

  function save(changes: Change[], words: string, next?: () => void) {
    if (!changes.length) return;
    setSaid(words);
    setLanded(new Set(changes.flatMap(({ after }) => after?.id ?? [])));
    startSaving(async () => {
      showNow(changes);
      const result = await tryChange(() => changeShifts({ week, changes }));
      if (result.ok) return next?.();
      toast.error(result.message);
      setSaid(result.message);
      setDone((done) => done.filter((other) => other !== changes));
      router.refresh();
    });
  }
  /** `next` happens once it's saved. */
  function change(changes: Change[], words: string, next?: () => void) {
    if (changes.length) setDone([...done, changes]);
    const made = changes.find(({ before, after }) => !before && after)?.after;
    if (made) setUsual(made.skillIds);
    save(changes, words, next);
  }
  // Closing the page now could lose a change.
  useEffect(() => {
    if (!saving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);
  function undo() {
    const last = done.at(-1);
    if (!last) return;
    setDone(done.slice(0, -1));
    save(undoOf(last), "Undone.");
  }

  // ---------- Dragging and picking ----------

  const [drag, setDrag] = useState<Drag | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  /** A place on the shift that was tapped. Its ends can be dragged with a finger. */
  const [selected, setSelected] = useState<Id>();
  /** Whether the last press was with a finger, which can't point as well as a mouse. */
  const finger = useRef(false);
  const [asking, setAsking] = useState<(Doing & { shown: Plan }) | null>(null);
  /** The side panel: the shift being changed, or roughly what a new one is. */
  const [form, setForm] = useState<{ places?: Place[]; start?: NewShift } | null>(null);

  const held = drag?.held ?? picked?.held;
  const person = held?.kind === "person" ? held : undefined;
  const isExtra = (placeId: Id) => extras.has(placeId);
  const chosen = selected ? shiftWith(now, selected) : [];

  /** Does what was planned. A new shift might need a skill first. */
  function carryOut(doing: Doing) {
    const plan = doing.plan();
    if (!plan) return;
    if (plan.refusal) return void toast.error(plan.refusal);
    if (!plan.changes) return setAsking({ ...doing, shown: plan });
    if (doing.staffId) {
      const made = plan.changes.flatMap(({ before, after }) => (!before && after?.staffId ? after.id : []));
      setExtras(new Set([...extras, ...made]));
    }
    change(plan.changes, plan.done);
    // A new shift might not be the right length yet.
    if (finger.current && !picked && typeof plan.where === "object")
      setSelected(plan.changes.at(-1)?.after?.id);
  }
  function openForm(start: { places?: Place[]; start?: NewShift }) {
    setPicked(null);
    setSelected(undefined);
    setForm(start);
  }
  function pick(staffId: Id) {
    const letGo = picked?.held.staffId === staffId;
    setSelected(undefined);
    setPicked(letGo ? null : { held: { kind: "person", staffId } });
    setSaid(letGo ? "" : "Now choose their shifts, or press Escape to stop.");
  }
  function press(event: PointerEvent<HTMLElement>) {
    finger.current = isFinger(event);
    const held = pickUp(now, event, picked?.held.staffId);
    if (!held) return;
    startDrag(event, held, (drag) => {
      setDrag(drag);
      setSelected(drag.touch && "places" in held ? held.places[0].id : undefined);
    });
  }
  function pressShift(placeId: Id, event: MouseEvent<HTMLElement>) {
    if (!picked) {
      const places = shiftWith(now, placeId);
      // The first tap is for dragging its ends, and the next one opens it.
      if (!finger.current || !event.detail || places.some(({ id }) => outs.has(id)) || places.some(({ id }) => id === selected)) return openForm({ places });
      setSelected(placeId);
      return setSaid(`${shiftWords(team, places[0])}. Press it again to change it.`);
    }
    const { held } = picked;
    carryOut({
      plan: () => planFor(now, held, { on: "shift", placeId }, { tapping: true, isExtra }),
      staffId: held.staffId,
      ...where(event),
    });
  }
  function pressTime(event: MouseEvent<HTMLElement>, day: number, gap?: { from: number; to: number }) {
    const { currentTarget, clientX: x, clientY: y } = event;
    const lane = currentTarget.closest<HTMLElement>("[data-lane]")!;
    // Beside a shift that was tapped, this only lets go of it.
    if (chosen.length) return setSelected(undefined);
    // A press from the keyboard isn't at any point. Only a gap can be pressed like that.
    const exact = event.detail > 0;
    if (!exact && !picked) return openForm({ start: { days: [day], ...gap } });
    const at = exact || !gap ? timeAt(lane, { x, y }) : gap.from;
    carryOut({
      plan: (skillIds) =>
        picked
          ? planFor(now, picked.held, { on: "time", day, at }, { skillIds: skillIds ?? picked.skillIds })
          : planNew(now, slotAt(now, day, at), { skillIds }),
      staffId: picked?.held.staffId,
      ...where(event),
      box: exact ? lane : currentTarget,
    });
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const typing = (event.target as Element).closest?.("input, select, textarea, [role=dialog]");
    if (event.key === "Escape" && !typing) setSelected(undefined);
    if (event.key.toLowerCase() !== "z" || event.shiftKey || !(event.metaKey || event.ctrlKey) || typing) return;
    event.preventDefault();
    undo();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // ---------- The page ----------

  /** The places on the shift in the side panel, unless it has started. */
  const toCome = placed.filter(({ id, start }) => start > time && form?.places?.some((place) => place.id === id));
  const taken = toCome.flatMap(({ id, staffId }) => (staffId && !outs.has(id) ? id : []));
  const outHere = [...new Set(form?.places?.flatMap(({ id }) => outs.get(id) ?? []))];

  /** These places, if nobody can work them: they're empty, or whoever is on them is out or away. */
  const uncovered = (places: PlacedShift[]) =>
    places.flatMap((place) => {
      const person = team.staff.find(({ id }) => id === place.staffId);
      return place.start > time && (!place.staffId || person?.away.some((away) => overlaps(away, place)))
        ? place.id
        : [];
    });
  const empty = uncovered(toCome);
  /** The days of a gap that haven't started. If they all have, it's what's left of the last one. */
  function stillAhead({ days, gap }: Problem): NewShift | undefined {
    const { from, to } = gap!;
    const soFar = minutesInto(week, time, team.zone);
    const ahead = days.filter((day) => day * DAY + from > soFar);
    const start = Math.ceil((soFar + 1) / 30) * 30 - days.at(-1)! * DAY;
    if (!ahead.length && start >= to) return;
    const slots = (ahead.length ? ahead : days.slice(-1)).map((day) =>
      onItsDay({ day, from: ahead.length ? from : start, to }),
    );
    const [slot] = slots;
    return { ...slot, days: slots.flatMap(({ day, from }) => (from === slot.from ? day : [])) };
  }
  function coverFor(problem: Problem) {
    const { kind, shiftId, gap, days } = problem;
    if (gap) {
      // There might be a shift then already, with nobody on it.
      const during = (place: PlacedShift) =>
        days.some((day) => overlaps(
          { start: place.day * DAY + place.from, end: place.day * DAY + place.to },
          { start: day * DAY + gap.from, end: day * DAY + gap.to },
        ));
      const waiting = uncovered(own.filter((place) => !place.staffId && during(place)));
      if (waiting.length) return () => onFindCover(waiting);
      const start = stillAhead(problem);
      // What most of the week's shifts need is the best guess at what this one does.
      const [most] = groupBy(own, ({ skillIds }) => `${skillIds}`).sort((a, b) => b.length - a.length);
      return start && (() => openForm({ start: { ...start, skillIds: most?.[0].skillIds, cover: true } }));
    }
    if (kind !== "empty" && kind !== "away") return;
    const same = new Set(shiftWith(now, shiftId!).map(({ id }) => id));
    const places = uncovered(own.filter(({ id }) => same.has(id)));
    return places.length ? () => onFindCover(places) : undefined;
  }
  const planWith = (held: Held, skillIds?: Id[]) => (spot: Spot, copy: boolean) =>
    planFor(now, held, spot, { copy, tapping: !drag, skillIds, isExtra });

  return (
    <>
      <WeekHeader week={week} thisWeek={thisWeek}>
        {buttons}
        {!over && team.skills.length > 0 && (
          <Button onClick={() => openForm({ start: { days: [day] } })}>
            <Plus />
            <span>
              Add<span className="max-sm:sr-only"> shifts</span>
            </span>
          </Button>
        )}
      </WeekHeader>
      {notice}

      {over && own.length > 0 && (
        <div className="grid gap-4">
          <p className="text-muted-foreground">This week is over, so it can’t be changed.</p>
          <WeekChart team={team} week={week} shifts={own} problems={[]} day={day} onDay={setDay} />
        </div>
      )}
      {over && !own.length && (
        <Empty className="rounded-3xl bg-muted">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarX2 />
            </EmptyMedia>
            <EmptyTitle>Nothing was planned</EmptyTitle>
            <EmptyDescription>This week is over, so it can’t be changed.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {!over && !team.skills.length && (
        <Empty className="rounded-3xl bg-muted">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Wrench />
            </EmptyMedia>
            <EmptyTitle>Nothing planned yet</EmptyTitle>
            <EmptyDescription>Every shift needs a skill, so add those first.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href="/app/skills">Add skills</Link>
            </Button>
          </EmptyContent>
        </Empty>
      )}
      {!over && team.skills.length > 0 && (
        <div
          ref={listenForHolds}
          onPointerDown={press}
          className={`flex flex-col gap-4 xl:grid xl:grid-cols-[15.5rem_minmax(0,1fr)] xl:items-start ${
            drag ? (drag.held.kind === "end" ? "cursor-ns-resize lg:cursor-ew-resize" : "cursor-grabbing") : ""
          }`}
        >
          <TeamPanel
            team={team}
            week={week}
            minutes={minutesByPerson(now)}
            picked={picked?.held.staffId}
            shift={chosen[0] && `${skillNames(team, chosen[0].skillIds)}, ${hoursWords(chosen[0].from, chosen[0].to)}`}
            saving={saving}
            onPick={pick}
            onEdit={() => openForm({ places: chosen })}
            onUndo={done.length ? undo : undefined}
          />
          <div className="grid min-w-0 gap-4">
            {own.length ? (
              <Attention
                problems={problems}
                coverFor={coverFor}
                onFix={({ shiftId, days, gap }) => {
                  if (shiftId) return openForm({ places: shiftWith(now, shiftId) });
                  const slots = days.map((day) => onItsDay({ day, from: gap!.from, to: gap!.to }));
                  const [{ from, to }] = slots;
                  openForm({ start: { days: slots.flatMap((slot) => (slot.from === from ? slot.day : [])), from, to } });
                }}
              />
            ) : (
              <NothingYet week={week} canCopy={placed.some((shift) => shift.week === addDays(week, -7))} />
            )}
            <WeekChart
              team={team}
              week={week}
              shifts={own}
              problems={problems}
              today={today}
              day={day}
              onDay={(day) => {
                setDay(day);
                setSelected(undefined);
              }}
              outs={new Map([...outs].map(([id, [{ staffId }]]) => [id, nameOf(staffId)]))}
              editing={{
                person: person?.staffId,
                fits: person && fitsFor(now, person.staffId, person.from?.id),
                moving: drag?.held.kind === "shift" ? drag.held.places[0].id : undefined,
                selected,
                landed,
                onShift: pressShift,
                onTime: pressTime,
                onCopy: (day, days) => {
                  const changes = copyDay(now, day, days);
                  const to = list(days.map((day) => dayNames[day]));
                  if (!changes.length) return void toast(`${to} already ${days.length === 1 ? "has" : "have"} those shifts.`);
                  change(changes, `Copied ${dayNames[day]} to ${to}.`);
                },
              }}
            />
          </div>
        </div>
      )}

      <p role="status" className="sr-only">
        {said}
      </p>
      {held && !asking && !form && (
        <Carry
          // After each press, the tag waits for the mouse to move, so what changed can be seen.
          key={drag ? "drag" : `${person?.staffId} ${done.length}`}
          held={held}
          drag={drag ?? undefined}
          resting={"places" in held ? hoursWords(held.places[0].from, held.places[0].to) : undefined}
          planAt={planWith(held, drag ? undefined : picked?.skillIds)}
          onDrop={({ spot, box }, copy, at) => {
            const staffId =
              held.kind === "person" || held.kind === "draw" ? held.staffId : undefined;
            const skillIds = held.kind === "draw" ? picked?.skillIds : undefined;
            carryOut({
              plan: (chosen) => planWith(held, chosen ?? skillIds)(spot, copy),
              box,
              at,
              staffId,
            });
          }}
          onDay={setDay}
          onStop={() => (drag ? setDrag(null) : setPicked(null))}
        >
          <Holding team={team} held={held} minutes={person && minutesByPerson(now).get(person.staffId)} />
        </Carry>
      )}
      {asking && (
        <SkillMenu
          team={team}
          staffId={asking.staffId}
          usual={usual}
          plan={asking.shown}
          box={asking.box}
          at={asking.at}
          onChoose={(skillIds) => {
            // Whoever is picked keeps the same skills for their next shifts.
            if (picked && picked.held.staffId === asking.staffId) setPicked({ ...picked, skillIds });
            carryOut({ ...asking, plan: () => asking.plan(skillIds) });
          }}
          onMore={() => {
            const { day, from, to } = asking.shown.where as { day: number; from: number; to: number };
            openForm({ start: { days: [day], from, to, staffId: asking.staffId } });
          }}
          onClose={() => setAsking(null)}
        />
      )}
      {form && (
        <ShiftSheet
          now={now}
          places={form.places}
          start={form.start && { skillIds: usual, ...form.start }}
          onSave={change}
          onSaveAndCover={(changes) =>
            change(changes, changes.length === 1 ? "Shift added." : `Added on ${changes.length} days.`, () =>
              onFindCover(changes.flatMap(({ after }) => after?.id ?? [])),
            )
          }
          onOut={taken.length ? () => onOut(taken) : undefined}
          onFindCover={empty.length ? () => onFindCover(empty) : undefined}
          needs={peopleOut(outHere, left, team.zone, teamVoice(team, week, placed))}
          onNeed={onNeed}
          onClose={() => setForm(null)}
        />
      )}
    </>
  );
}

/** Where something was pressed. From the keyboard, that's the middle of it. */
function where({ currentTarget: box, detail, clientX, clientY }: MouseEvent<HTMLElement>) {
  const { left, top, width, height } = box.getBoundingClientRect();
  return { box, at: detail ? { x: clientX, y: clientY } : { x: left + width / 2, y: top + height / 2 } };
}

/** What's in someone's hand, at the top of the tag. */
function Holding({ team, held, minutes = 0 }: { team: RotaTeam; held: Held; minutes?: number }) {
  if (held.kind === "person") {
    const person = team.staff.find(({ id }) => id === held.staffId);
    return (
      <div className="flex items-center gap-2 pb-0.5">
        <Face name={person?.name ?? ""} small />
        <div className="min-w-0 leading-tight">
          <p className="truncate text-base font-semibold">{person?.name}</p>
          <p className="opacity-75">
            {inHours(minutes)} of {inHours(person?.maxWeekMinutes ?? 0)} hours
          </p>
        </div>
      </div>
    );
  }
  if (held.kind === "draw") return null;
  return <p className="text-base font-semibold">{skillNames(team, held.places[0].skillIds)}</p>;
}

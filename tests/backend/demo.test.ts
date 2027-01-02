import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import type { Actions } from "@/components/app/App";
import { openRepair, timesAway, type Cafe } from "@/demo/cafe";
import { freshCafe } from "@/demo/freshCafe";
import * as demoRead from "@/demo/read";
import * as demoRepairs from "@/demo/repairs";
import * as demoRota from "@/demo/rota";
import * as demoTeam from "@/demo/team";
import { getMyShifts } from "@/lib/me";
import * as appRepairs from "@/lib/repairs";
import * as appRota from "@/lib/rota";
import * as appTeam from "@/lib/team";
import { askedAbout, callList, chosenRepair } from "@/repair/calls";
import { solverInput, type Asked, type PastRepair, type Reply } from "@/repair/saved";
import { Refusal, why } from "@/rota/checks";
import { asPlace, type Change, type Place } from "@/rota/edit";
import { repairsOut, rotaTeam } from "@/rota/page";
import { addDays, DAY, dayAt, instantAt, mondayOf, parseRange } from "@/rota/time";
import { inSkillOrder, placeShifts } from "@/rota/week";
import { getManager } from "@/server/auth";
import { closeDb, inTransaction } from "@/server/db";
import { getLeftEmpty, getOpenRepair, getPastRepairs } from "@/server/repairs";
import { getRota } from "@/server/rota";
import { getTeam, getTeamManagers, hashLink, newLinkToken, type TeamManager } from "@/server/team";
import { plan } from "@/solver/plan";
import { overlaps } from "@/solver/rules";
import type { Id, Range } from "@/solver/types";
import { random } from "../helpers";
import { as, at, newManager } from "./fakeNext";

/**
 * The demo does in the browser what the server does with the database. This makes the same random
 * changes to both, and checks that they always say the same and end up the same.
 *
 * To try more of them: `SEEDS=4-20 npx vitest run --project backend tests/backend/demo.test.ts`
 */

vi.mock("next/headers", () => import("./fakeNext"));
vi.mock("next/cache", () => import("./fakeNext"));

/** When the database made the last change, so that the demo can make it at the same moment. */
const clock = vi.hoisted(() => ({ now: 0 }));
vi.mock("@/server/db", async (load) => {
  const real = await load<typeof import("@/server/db")>();
  const inTransaction: typeof real.inTransaction = (work) =>
    real.inTransaction(async (db) => {
      clock.now = (await db.query("select now()")).rows[0].now.getTime();
      return work(db);
    });
  return { ...real, inTransaction };
});

const [firstSeed, lastSeed] = (process.env.SEEDS ?? "1-2").split("-").map(Number);
/** So that reading a team many times only asks for a pass once. */
vi.mock("@/server/auth", async (load) => {
  const real = await load<typeof import("@/server/auth")>();
  let pass: ReturnType<typeof real.getToken> | undefined;
  return { ...real, getToken: () => (pass ??= real.getToken()) };
});

const seeds = Array.from({ length: lastSeed - firstSeed + 1 }, (_, i) => firstSeed + i);

type Name = keyof Actions;
type Result = { ok: true } | { ok: false; message: string };
const app = { ...appTeam, ...appRota, ...appRepairs } as unknown as Record<Name, (...input: unknown[]) => Promise<Result>>;
const demo = { ...demoTeam, ...demoRota, ...demoRepairs } as unknown as Record<
  Name,
  (cafe: Cafe, now: number, ...input: unknown[]) => object | void
>;

const zone = "Europe/London";
const today = dayAt(Date.now(), zone);
const thisWeek = mondayOf(today);
/** The next two weeks where the clocks change. */
const clockWeeks = Array.from({ length: 52 }, (_, i) => addDays(thisWeek, 7 * (i + 1))).filter(
  (week) => instantAt(addDays(week, 7), 0, zone) - instantAt(week, 0, zone) !== 7 * DAY * 60_000,
);

let nadia: TeamManager, ravi: TeamManager;
const made: Id[] = [];

beforeAll(async () => {
  const jars = await Promise.all(["Nadia", "Ravi"].map(newManager));
  [nadia, ravi] = await Promise.all(
    jars.map((jar) =>
      at(jar, async () => {
        const { id, ...manager } = (await getManager())!;
        return { user_id: id, ...manager };
      }),
    ),
  );
  as(jars[0]);
});
// So that the same two managers can run another team.
afterEach(() =>
  inTransaction(async (db) => {
    for (const table of ["incidents where team_id", "rota_weeks where team_id", "teams where id"])
      await db.query(`delete from ${table} = any($1)`, [made]);
  }),
);
afterAll(closeDb);

// ---------- The same cafe in both ----------

const iso = (time: number | null | undefined) => (time == null ? null : new Date(time).toISOString());

/** The demo's cafe, saved in the database too. In half of them the whole week is still to come. */
async function open(seed: number, onlyWeek?: string): Promise<Cafe> {
  const fresh = JSON.stringify(freshCafe(Date.now() + (seed % 2) * 7 * DAY * 60_000));
  const cafe: Cafe = JSON.parse(fresh.replaceAll("00000000-0000-4000-8000-", crypto.randomUUID().slice(0, 24)));
  cafe.you = nadia.user_id;
  cafe.managers = [nadia, ravi];
  for (const invite of cafe.invites) invite.created_by = ravi.user_id;
  for (const { link } of cafe.staff) if (link) link.token = newLinkToken();
  if (onlyWeek) cafe.shifts = cafe.shifts.filter(({ week }) => week === onlyWeek);

  const team_id = cafe.team.id;
  const during = ({ start, end }: Range) => `[${iso(start)},${iso(end)})`;
  const weeks = Object.entries(cafe.versions).map(([week_start, version]) => ({ id: crypto.randomUUID(), team_id, week_start, version }));
  const weekIds = new Map(weeks.map(({ id, week_start }) => [week_start, id]));
  const tables: Record<string, object[]> = {
    teams: [cafe.team],
    team_managers: cafe.managers.map(({ user_id }) => ({ team_id, user_id })),
    team_invites: cafe.invites.map((invite) => ({ ...invite, team_id, token_hash: `\\x${hashLink(newLinkToken()).toString("hex")}` })),
    opening_hours: cafe.hours.map((day) => ({ team_id, ...day })),
    skills: cafe.skills.map((skill) => ({ team_id, ...skill })),
    staff: cafe.staff.map(({ id, name, phone, email, agreedAt, maxWeekMinutes, link, active }) => ({
      ...{ id, team_id, display_name: name, phone, email, active, max_week_minutes: maxWeekMinutes },
      contact_agreed_at: iso(agreedAt),
      link_token_hash: link && `\\x${hashLink(link.token).toString("hex")}`,
      link_made_at: iso(link?.madeAt),
    })),
    staff_skills: cafe.staff.flatMap(({ id, skillIds }) => skillIds.map((skill_id) => ({ team_id, staff_id: id, skill_id }))),
    staff_windows: cafe.away.map(({ id, staffId, ...time }) => ({ id, team_id, staff_id: staffId, kind: "unavailable", during: during(time) })),
    rota_weeks: weeks,
    shifts: cafe.shifts.map(({ id, week, skillIds, ...time }) => ({ id, team_id, rota_week_id: weekIds.get(week), skill_id: skillIds[0], during: during(time) })),
    shift_extra_skills: cafe.shifts.flatMap(({ id, skillIds }) => skillIds.slice(1).map((skill_id) => ({ team_id, shift_id: id, skill_id }))),
    assignments: cafe.shifts.flatMap(({ id, staffId, ...time }) => (staffId ? { shift_id: id, team_id, staff_id: staffId, during: during(time) } : [])),
    incidents: cafe.repairs.map(({ id, openedAt, coveredAt, closedAt }) => ({ id, team_id, opened_at: iso(openedAt), covered_at: iso(coveredAt), closed_at: iso(closedAt) })),
    absences: cafe.repairs.flatMap((repair) =>
      repair.out.map(({ id, staffId, range, cancelled }) => ({
        ...{ id, team_id, incident_id: repair.id, staff_id: staffId, during: during(range) },
        cancelled_at: cancelled ? iso(repair.closedAt) : null,
      })),
    ),
    events: cafe.repairs.flatMap(({ id, steps }) =>
      steps.flatMap(({ kind, at, staffId, shiftIds }) =>
        (shiftIds.length ? shiftIds : [null]).map((shift_id) => ({ team_id, incident_id: id, actor: "manager", kind, staff_id: staffId, shift_id, at: iso(at) })),
      ),
    ),
  };
  await inTransaction(async (db) => {
    for (const [table, rows] of Object.entries(tables)) {
      const columns = Object.keys(rows[0]).join();
      await db.query(
        `insert into ${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::${table}, $1)`,
        [JSON.stringify(rows)],
      );
    }
  });
  made.push(team_id);
  return cafe;
}

/** Everything the pages would show. */
const fromDatabase = (tokens: string[]) =>
  everything(
    {
      team: async () => (await getTeam())!,
      managers: getTeamManagers,
      rota: getRota,
      repair: getOpenRepair,
      past: getPastRepairs,
      leftEmpty: getLeftEmpty,
      mine: getMyShifts,
    },
    tokens,
  );
const fromDemo = (cafe: Cafe, tokens: string[], now = Date.now()) =>
  everything(
    {
      team: async () => demoRead.getTeam(cafe, now),
      managers: async () => cafe.managers,
      rota: async (week, others) => demoRead.getRota(cafe, week, others),
      repair: async () => demoRead.getOpenRepair(cafe, now),
      past: async () => demoRead.getPastRepairs(cafe),
      leftEmpty: async (repairIds) => demoRead.getLeftEmpty(cafe, repairIds),
      mine: async (token) => demoRead.getMyShifts(cafe, now, token),
    },
    tokens,
  );

async function everything(
  read: {
    team: () => Promise<NonNullable<Awaited<ReturnType<typeof getTeam>>>>;
    managers: typeof getTeamManagers;
    rota: typeof getRota;
    repair: typeof getOpenRepair;
    past: typeof getPastRepairs;
    leftEmpty: typeof getLeftEmpty;
    mine: typeof getMyShifts;
  },
  tokens: string[],
) {
  const team = await read.team();
  const [managers, rota, repair, past, left, mine] = await Promise.all([
    read.managers(),
    // Last week, this week and the five after it, with the ones where the clocks change.
    read.rota(thisWeek, [addDays(thisWeek, 21), addDays(thisWeek, 35), ...clockWeeks]),
    read.repair(),
    read.past(),
    read.leftEmpty(repairsOut(team)),
    Promise.all(tokens.map(read.mine)),
  ]);
  const time = (text: string | null) => text && Date.parse(text);
  /** These can be in any order when they start and end together. */
  const away = <T extends { id: Id; during: string }>(times: T[]) =>
    times
      .map(({ during, ...rest }) => ({ ...rest, ...parseRange(during) }))
      .sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1));
  /** So can whatever was saved at the same moment. */
  const asLog = (steps: PastRepair["steps"]) =>
    steps
      .flatMap(({ kind, at, staffId, shiftIds }) => (shiftIds.length ? shiftIds : [null]).map((id) => `${at} ${kind} ${staffId} ${id}`))
      .sort();
  return {
    team: {
      ...team,
      staff: team.staff.map((person) => ({
        ...person,
        contact_agreed_at: time(person.contact_agreed_at),
        link_made_at: time(person.link_made_at),
        staff_skills: person.staff_skills.map(({ skill_id }) => skill_id).sort(),
        staff_windows: away(person.staff_windows),
        absences: away(person.absences),
      })),
      opening_hours: team.opening_hours.map(({ weekday, opens, closes }) => ({ weekday, opens: opens.slice(0, 5), closes: closes.slice(0, 5) })),
      team_invites: team.team_invites.map((invite) => ({ ...invite, expires_at: time(invite.expires_at) })),
    },
    managers: managers.toSorted((a, b) => (a.user_id < b.user_id ? -1 : 1)),
    // The database can give back the weeks in any order, but not the shifts in them.
    rota: { ...rota, shifts: rota.shifts.toSorted((a, b) => (a.week < b.week ? -1 : Number(a.week > b.week))) },
    repair: repair && {
      ...repair,
      answers: repair.answers.map((answer) => ({ ...answer, givesUp: answer.givesUp ?? null, overLimits: !!answer.overLimits })),
    },
    past: past.map(({ steps, ...rest }) => ({ ...rest, steps: asLog(steps) })),
    left: left.map(({ staffId, shiftId }) => `${staffId} ${shiftId}`).sort(),
    mine,
  };
}
type Everything = Awaited<ReturnType<typeof everything>>;

/** Whatever has an id, with what's known about it. */
const known = ({ team, rota, repair }: Everything): [about: string, id: Id][] => [
  ...team.skills.map(({ id, ...skill }): [string, Id] => [JSON.stringify(skill), id]),
  ...team.team_invites.map(({ id, ...invite }): [string, Id] => [JSON.stringify(invite), id]),
  ...team.staff.map(({ id, ...person }): [string, Id] => [JSON.stringify(Object.entries(person).sort()), id]),
  ...team.staff.flatMap(({ id: who, staff_windows, absences }) => [
    ...staff_windows.map(({ id, start, end }): [string, Id] => [`away ${who} ${start} ${end}`, id]),
    ...absences.map(({ id, start, end }): [string, Id] => [`out ${who} ${start} ${end}`, id]),
  ]),
  ...rota.shifts.map(({ id, ...shift }): [string, Id] => [JSON.stringify(Object.entries(shift).sort()), id]),
  ...(repair ? [["repair", repair.id] as [string, Id]] : []),
];

/** Both make their own ids. This gives whatever is new in the demo the id it has in the database. */
function pairUp(cafe: Cafe, inDemo: Everything, inDatabase: Everything): Cafe {
  const [ours, theirs] = [known(inDemo), known(inDatabase)];
  const isIn = (all: [string, Id][]) => {
    const ids = new Set(all.map(([, id]) => id));
    return (id: Id) => ids.has(id);
  };
  const unpaired = Map.groupBy(theirs.filter(([, id]) => !isIn(ours)(id)), ([about]) => about);
  const names = new Map(
    ours.filter(([, id]) => !isIn(theirs)(id)).map(([about, id]) => [id, unpaired.get(about)?.pop()?.[1] ?? id]),
  );
  return rename(cafe, names);
}
const rename = (cafe: Cafe, names: Map<string, string>): Cafe =>
  names.size ? JSON.parse(JSON.stringify(cafe).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (id) => names.get(id) ?? id)) : cafe;

// ---------- Random changes ----------

type World = { cafe: Cafe; now: number; next: () => number; last: { [A in Name]?: Parameters<Actions[A]> } };
type Input<A extends Name> = Parameters<Actions[A]>;

/** What the pages could send about the cafe as it is now. */
function choices({ cafe, now, next, last }: World) {
  const chance = (share: number) => next() < share;
  const between = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  const pick = <T>(items: T[]): T => items[Math.floor(next() * items.length)];
  const some = <T>(items: T[], most: number) =>
    items
      .map((item) => ({ item, order: next() }))
      .sort((a, b) => a.order - b.order)
      .slice(0, between(1, most))
      .map(({ item }) => item);
  const ids = (items: { id: Id }[]) => items.map(({ id }) => id);

  const gone = crypto.randomUUID();
  const active = cafe.staff.filter((person) => person.active);
  const anyone = () => pick(active).id;
  /** Someone who has left, if anyone has. */
  const nobody = () => pick(ids(cafe.staff.filter((person) => !person.active)).concat(gone));
  const toCome = cafe.shifts.filter(({ start }) => start > now).sort((a, b) => a.start - b.start);
  /** The same few shifts most of the time, so that one change gets in the way of another. */
  const near = chance(0.85) ? toCome.slice(0, 16) : toCome;
  const lately = cafe.shifts.filter(({ week }) => week >= addDays(thisWeek, -7));
  const open = openRepair(cafe);
  const closed = () => pick(cafe.repairs.filter(({ closedAt }) => closedAt)).id;
  const isOut = (at: Cafe["shifts"][number]) =>
    open?.out.some(({ staffId, range, cancelled }) => !cancelled && staffId === at.staffId && overlaps(range, at));
  const givenUp = (open?.answers ?? []).flatMap(({ givesUp }) => givesUp ?? []);
  const needed = toCome.filter((at) => isOut(at) || open?.wanted.includes(at.id) || givenUp.includes(at.id));
  /** The shifts and people that finding cover is about. */
  const involved = toCome.filter((at) => needed.includes(at) || open?.answers.some(({ shiftId }) => shiftId === at.id));
  const stillOut = cafe.repairs.flatMap(({ out }) => out.flatMap(({ staffId, range, cancelled }) => (range.end > now && !cancelled ? staffId : [])));
  const asked = active.filter(({ id }) => stillOut.includes(id) || open?.answers.some(({ staffId }) => staffId === id));

  // ----- Finding cover -----

  /** The best repair, and who the page would say to ring. */
  function arranging() {
    const repair = demoRead.getOpenRepair(cafe, now);
    if (!repair) return;
    const team = rotaTeam(demoRead.getTeam(cafe, now));
    const input = { ...solverInput({ team, shifts: cafe.shifts, repair, now }), timeLimitMs: 300 };
    const from = performance.now();
    const found = { plan: plan(input, () => performance.now() - from), planning: false, chosen: 0, agreed: input.lockedChanges, noAnswer: [] };
    return { chosen: chosenRepair(found)!, calls: callList(found, (id) => cafe.shifts.find((at) => at.id === id)!.start) };
  }
  const answerTo = (call: ReturnType<typeof callList>[number], reply: Reply) => ({
    incidentId: open!.id,
    staffId: call.staffId,
    asked: askedAbout(call).map(({ shiftId, givesUp, overLimits }) => ({ shiftId, givesUp, overLimits })),
    reply,
  });
  const repairInput = ({ changes, uncoveredShiftIds }: NonNullable<ReturnType<typeof chosenRepair>>) => ({
    id: crypto.randomUUID(),
    incidentId: open!.id,
    changes: changes.map(({ to, shiftId, givesUp, overLimits }) => ({ staffId: to, shiftId, givesUp, overLimits })),
    uncovered: uncoveredShiftIds,
    versions: Object.entries(cafe.versions).map(([week, version]) => ({ week, version })),
    provenBest: true,
  });
  /** The next step to change the rota: a yes from someone who hasn't said it yet, or the change itself. */
  function seeItThrough(): [Name, unknown[]] | undefined {
    const now = arranging();
    if (!now) return;
    const call = now.calls.find(({ toAsk }) => toAsk.length);
    return call ? ["saveAnswer", [answerTo(call, "yes")]] : ["applyRepair", [repairInput(now.chosen)]];
  }

  // ----- The rota -----

  const planned = new Set(cafe.shifts.map(({ week }) => week));
  /** Empty weeks that come straight after one with shifts. */
  const ready = [...planned].map((week) => addDays(week, 7)).filter((week) => week >= thisWeek && !planned.has(week));
  const weekToPlan = () =>
    chance(0.7)
      ? pick(involved.length ? involved : near).week
      : pick([0, 1, 2, 3].map((ahead) => addDays(thisWeek, ahead * 7)).concat(clockWeeks, clockWeeks.map((week) => addDays(week, -7))));
  const wrongWeek = () => pick([addDays(thisWeek, -7), addDays(thisWeek, 7 * 53)]);

  /** Some changes to one week, like the rota page would make. */
  function edits(monday: string, isOdd: boolean): Change[] {
    const places = placeShifts(cafe.shifts.filter((at) => at.week === monday), monday, zone).map(asPlace);
    const needs = () => inSkillOrder(ids(some(cafe.skills, chance(0.3) ? 2 : 1)));
    const who = () => (chance(0.2) ? null : chance(0.3) && asked.length ? pick(asked).id : anyone());
    const slot = () => {
      // The middle of the night is when the clocks change.
      const from = 15 * (chance(0.2) ? between(0, 12) : between(24, 80));
      return { day: chance(0.3) ? 6 : between(0, 6), from, to: from + 15 * between(1, 40) };
    };
    const add = (): Change => ({ before: null, after: { id: crypto.randomUUID(), skillIds: needs(), staffId: who(), ...slot() } });
    const about = places.filter(({ id }) => (chance(0.6) ? involved : near).some((at) => at.id === id));
    const [first, second, ...others] = places.length ? some(about.length ? about : places, 3) : [];
    if (isOdd)
      return [
        pick([
          () => ({ before: null, after: { ...add().after!, staffId: nobody() } }),
          () => ({ before: null, after: { ...add().after!, skillIds: [gone] } }),
          // Someone else changed it in the meantime, or it's there already.
          ...(first ? [() => ({ before: { ...first, from: first.from + 15 }, after: null }), () => ({ before: null, after: first })] : []),
        ])(),
      ];
    if (!first || chance(0.15)) return Array.from({ length: between(1, 3) }, add);
    // Filling everything that was needed by hand finishes a repair too.
    const empty = places.filter(({ id }) => open?.wanted.includes(id));
    if (empty.length && chance(0.3)) return empty.map((before) => ({ before, after: { ...before, staffId: anyone() } }));
    if (second && !others.length && chance(0.5))
      return [
        { before: first, after: { ...first, staffId: second.staffId } },
        { before: second, after: { ...second, staffId: first.staffId } },
      ];
    return [first, second ?? [], others].flat().map((before: Place): Change => {
      const over = pick([() => ({ staffId: who() }), () => ({ staffId: who() }), slot, () => ({ skillIds: needs() })]);
      return { before, after: chance(0.25) ? null : { ...before, ...over() } };
    });
  }

  // ----- Every change -----

  /** With `isOdd`, it's something wrong, or from a page that's out of date. It's undefined if there's nothing to change yet. */
  const inputs: { [A in Name]: (isOdd: boolean) => Input<A> | undefined } = {
    markOut(isOdd) {
      const filled = near.filter(({ staffId }) => staffId);
      const at = pick(isOdd ? lately : filled.length ? filled : toCome.filter(({ staffId }) => staffId));
      return [{ staffId: (isOdd && chance(0.3)) || !at.staffId ? anyone() : at.staffId, shiftId: at.id, length: pick(["shift", "day", "week"]) }];
    },
    cancelOut(isOdd) {
      const all = cafe.repairs.flatMap(({ out }) => out);
      const from = isOdd ? all : all.filter(({ range, cancelled }) => !cancelled && range.end > now);
      return from.length ? [ids(some(from, 2))] : undefined;
    },
    wantCover(isOdd) {
      const isAway = (at: Cafe["shifts"][number]) => timesAway(cafe, at.staffId!).some((range) => overlaps(range, at));
      const from = isOdd ? lately : near.filter((at) => !at.staffId || isAway(at));
      return from.length ? [ids(some(from, 3))] : undefined;
    },
    stopLooking(isOdd) {
      const from = isOdd ? ids(lately) : (open?.wanted ?? []);
      return from.length ? [some(from, 2)] : undefined;
    },
    saveAnswer(isOdd) {
      if (!open) return isOdd ? [{ incidentId: closed(), staffId: anyone(), asked: [{ shiftId: pick(toCome).id }], reply: "yes" }] : undefined;
      const call = !isOdd && chance(0.3) && pick(arranging()!.calls);
      if (call) return [answerTo(call, pick(["yes", "yes", "yes", "no", "no_answer"]))];
      const staffId = isOdd && chance(0.2) ? nobody() : anyone();
      const shifts = some(!isOdd || chance(0.5) ? needed : lately, 2);
      const own = (isOdd ? lately : toCome).filter((at) => at.staffId === staffId && !shifts.includes(at));
      const about = shifts.map(({ id }, index): Asked => {
        const givesUp = chance(0.6) ? own[index]?.id : undefined;
        return { shiftId: id, givesUp, overLimits: givesUp ? undefined : chance(0.2) };
      });
      return about.length ? [{ incidentId: open.id, staffId, asked: about, reply: pick(["yes", "yes", "yes", "no", "no_answer"]) }] : undefined;
    },
    takeBack(isOdd) {
      if (isOdd) return [{ incidentId: open?.id ?? closed(), staffId: anyone(), reply: "no_answer" }];
      const answer = pick(open?.answers ?? []);
      return answer && [{ incidentId: open!.id, staffId: answer.staffId, reply: answer.reply }];
    },
    startAgain: (isOdd) => (isOdd ? [closed()] : open && [open.id]),
    applyRepair(isOdd) {
      if (isOdd && last.applyRepair && chance(0.4)) return last.applyRepair;
      const now = arranging();
      if (!now) return;
      const input = repairInput(now.chosen);
      if (!isOdd) return [input];
      const { changes, uncovered, versions } = input;
      const wrong = pick([
        { incidentId: closed() },
        { versions: versions.map(({ week, version }) => ({ week, version: version - 1 })) },
        { changes: changes.slice(1) },
        { changes: changes.slice(1), uncovered: uncovered.concat(changes[0]?.shiftId ?? []) },
        { changes: changes.map((change) => ({ ...change, staffId: anyone() })) },
      ]);
      return [{ ...input, ...wrong }];
    },

    changeShifts(isOdd) {
      if (isOdd && chance(0.3)) return [{ week: wrongWeek(), changes: edits(thisWeek, false) }];
      const week = weekToPlan();
      return [{ week, changes: edits(week, isOdd) }];
    },
    copyLastWeek: (isOdd) => [isOdd ? pick([wrongWeek(), weekToPlan()]) : pick(ready)],
    saveOpeningHours: () => [
      Array.from({ length: 7 }, () => (chance(0.1) ? null : { opens: `0${between(0, 9)}:30`, closes: `${between(10, 23)}:00` })),
    ],
    addTimeAway(isOdd) {
      const from = chance(0.7) ? dayAt(pick(near).start, zone) : addDays(today, between(-3, 20));
      const good = { staffId: anyone(), from, to: addDays(from < today ? today : from, between(0, 8)) };
      if (!isOdd) return [good];
      const wrong = pick([{ staffId: nobody() }, { from: "" }, { to: "" }, { to: addDays(from, -1) }, { to: addDays(from, 400) }, { from: addDays(today, -9), to: addDays(today, -1) }]);
      return [{ ...good, ...wrong }];
    },
    removeTimeAway: (isOdd) => (isOdd ? [gone] : cafe.away.length ? [pick(cafe.away).id] : undefined),

    savePerson(isOdd) {
      const good = {
        id: chance(0.6) ? anyone() : undefined,
        name: pick(["Zoë", "alex", "Alex", "  Sam ", "Noor"]),
        phone: pick(["", "07700 900999", "+44 7700 900998 "]),
        email: pick(["", "someone@example.com"]),
        agreed: chance(0.7),
        weekHours: between(0, 90) / 2,
        skillIds: ids(some(cafe.skills, 4)),
      };
      return [isOdd ? { ...good, ...pick([{ id: nobody() }, { name: "  " }, { phone: "nope" }, { email: "nope" }, { skillIds: [gone] }]) } : good];
    },
    // Enough people have to stay for there to be anyone to ask.
    removePerson: (isOdd) => (isOdd ? [nobody()] : active.length > 8 ? [chance(0.7) && asked.length ? pick(asked).id : anyone()] : undefined),
    makeStaffLink: (isOdd) => [isOdd ? nobody() : anyone()],
    turnOffStaffLink: (isOdd) => [isOdd ? nobody() : anyone()],

    addSkill: (isOdd) => [isOdd ? pick(["  ", "tILL", "Keys"]) : `${pick(["Bar", " zest", "Élan"])} ${between(1, 999)}`],
    renameSkill(isOdd) {
      const { id } = pick(cafe.skills);
      const wrong: Input<"renameSkill">[] = [[gone, "Bar"], [id, "  "], [id, cafe.skills[0].name.toUpperCase()]];
      return isOdd ? pick(wrong) : [id, pick(["  Floor ", "first aid", "Shutters"])];
    },
    removeSkill(isOdd) {
      const unused = cafe.skills.filter(({ id }) => !cafe.shifts.some(({ skillIds }) => skillIds.includes(id)));
      if (isOdd) return [pick([gone, pick(cafe.skills).id])];
      return unused.length ? [pick(unused).id] : undefined;
    },
    saveTeam(isOdd) {
      const good = {
        ...{ name: pick(["Juniper", "  Juniper Cafe "]), timezone: zone, restHours: between(0, 28) / 2, weekHours: between(0, 96) / 2 },
        weeksAhead: chance(0.3) ? undefined : between(0, 5),
      };
      return [isOdd ? { ...good, ...pick([{ name: "  " }, { timezone: "Europe/Paris" }]) } : good];
    },
    createInvite: () => [],
    cancelInvite: (isOdd) => (isOdd ? [gone] : cafe.invites.length ? [pick(cafe.invites).id] : undefined),
    // In the demo you can't leave, so that's different.
    removeManager: (isOdd) => [isOdd ? "nobody" : ravi.user_id],
  };
  return { inputs, seeItThrough };
}

/** How many of each to make, and how many of those with something wrong. */
const amounts: Record<Name, [all: number, odd: number]> = {
  ...{ markOut: [4, 1], cancelOut: [6, 1], wantCover: [3, 1], stopLooking: [3, 1] },
  ...{ saveAnswer: [4, 2], takeBack: [3, 1], startAgain: [2, 1], applyRepair: [4, 2] },
  ...{ changeShifts: [13, 3], copyLastWeek: [2, 1], saveOpeningHours: [1, 0], addTimeAway: [4, 1], removeTimeAway: [2, 1] },
  ...{ savePerson: [5, 2], removePerson: [3, 1], makeStaffLink: [3, 1], turnOffStaffLink: [2, 1] },
  ...{ addSkill: [2, 1], renameSkill: [2, 1], removeSkill: [2, 1], saveTeam: [2, 1] },
  ...{ createInvite: [1, 0], cancelInvite: [2, 1], removeManager: [2, 1] },
};

/** If several people have said yes already, it can name any of them. */
const plain = (result: Result) =>
  result.ok ? result : { ...result, message: result.message.replace(/^.+(?= has already said yes)/, "Someone") };

/** How often each change was made, and why it was refused. */
const tally = new Map<string, number>();

test.each(seeds)("the demo does what the app does (%i)", { timeout: 60_000 }, async (seed) => {
  let cafe = await open(seed);
  const links = new Map(cafe.staff.flatMap(({ id, link }) => (link ? [[id, link.token]] : [])));
  expect(await fromDemo(cafe, [...links.values()])).toEqual(await fromDatabase([...links.values()]));

  const next = random(seed);
  const last: World["last"] = {};
  const waiting = Object.entries(amounts)
    .flatMap(([name, [all, odd]]) => Array.from({ length: all }, (_, i) => ({ name: name as Name, isOdd: i < odd, order: next(), answers: next() * 7 })))
    .sort((a, b) => a.order - b.order);

  for (let step = 1; waiting.length; step++) {
    const { inputs, seeItThrough } = choices({ cafe, now: Date.now(), next, last });
    /** First more people are out and more is said, so that the next change has plenty to get wrong. */
    function buildUp(): [Name, unknown[]] | undefined {
      if ((openRepair(cafe)?.answers.length ?? 0) >= waiting[0].answers) return;
      const name = (["saveAnswer", "markOut", "saveAnswer", "wantCover", "saveAnswer"] as const)[step % 5];
      const input = inputs[name](false);
      return input && [name, input];
    }
    /** Anything that isn't possible yet has to wait. */
    function firstPossible(): [Name, unknown[]] | undefined {
      for (const [index, { name, isOdd }] of waiting.entries()) {
        const input = inputs[name](isOdd);
        if (!input) continue;
        waiting.splice(index, 1);
        return [name, input];
      }
    }
    /** If they're all waiting, one of these gives them something to change. */
    function another(): [Name, unknown[]] {
      const name = (["markOut", "wantCover", "addSkill"] as const)[step % 3];
      return [name, inputs[name](false) ?? inputs.addSkill(false)!];
    }
    // Plenty of repairs have to get as far as changing the rota.
    const [name, input] = (next() < 0.1 && seeItThrough()) || buildUp() || firstPossible() || another();
    Object.assign(last, { [name]: input });
    const about = `seed ${seed}, step ${step}: ${name} ${JSON.stringify(input)}`;

    // The database goes first, so the demo knows what time it was.
    clock.now = Date.now();
    const inApp: Result & { token?: string } = await app[name](...input);
    const now = clock.now;
    const copy = structuredClone(cafe);
    let inDemo: typeof inApp;
    try {
      inDemo = { ok: true, ...demo[name](copy, now, ...input) };
      cafe = copy;
    } catch (error) {
      if (!(error instanceof Refusal)) throw new Error(about, { cause: error });
      inDemo = { ok: false, message: error.message };
    }
    // The secret part of a link is always different.
    if (inApp.token && inDemo.token) {
      cafe = rename(cafe, new Map([[inDemo.token, inApp.token]]));
      if (name === "makeStaffLink") links.set(input[0] as Id, inApp.token);
      inDemo.token = inApp.token;
    }
    expect(plain(inDemo), about).toEqual(plain(inApp));
    const outcome = `${name} ${inApp.ok ? "ok" : inApp.message}`;
    tally.set(outcome, (tally.get(outcome) ?? 0) + 1);

    if (!inApp.ok) continue;
    const tokens = [...links.values()];
    const saved = await fromDatabase(tokens);
    cafe = pairUp(cafe, await fromDemo(cafe, tokens), saved);
    expect(await fromDemo(cafe, tokens), about).toEqual(saved);
  }
});

/** Makes chosen changes in both, one at a time, for what random ones hardly ever get to. */
async function sideBySide(onlyWeek?: string) {
  let cafe = await open(0, onlyWeek);
  const staff = Object.fromEntries(cafe.staff.map(({ name, id }) => [name, id]));
  const monday = addDays(thisWeek, 7);

  /** Gives back "ok", or why it was refused. */
  async function both<A extends Name>(name: A, ...input: Parameters<Actions[A]>) {
    const inApp = await app[name](...input);
    if (inApp.ok) demo[name](cafe, clock.now, ...input);
    else expect(() => demo[name](structuredClone(cafe), clock.now, ...input)).toThrow(inApp.message);
    const saved = await fromDatabase([]);
    cafe = pairUp(cafe, await fromDemo(cafe, []), saved);
    expect(await fromDemo(cafe, [])).toEqual(saved);
    return inApp.ok ? "ok" : inApp.message;
  }
  const find = (shiftId: Id) => cafe.shifts.find(({ id }) => id === shiftId)!;
  const place = (shiftId: Id) => asPlace(placeShifts([find(shiftId)], find(shiftId).week, zone)[0]);
  return {
    both,
    staff,
    cafe: () => cafe,
    repair: () => openRepair(cafe)!,
    /** Someone's first shift next week, or their shift on one day of it. */
    shiftOf: (name: string, day?: string) =>
      cafe.shifts.find(({ staffId, week, start }) => week === monday && staffId === (staff[name] ?? null) && (!day || dayAt(start, zone) === day))!.id,
    whoIsOn: (shiftId: Id) => cafe.staff.find(({ id }) => id === find(shiftId).staffId)?.name,
    isOut: (name: string, shiftId: Id) => both("markOut", { staffId: staff[name], shiftId, length: "shift" }),
    say: (name: string, shiftId: Id, givesUp?: Id) =>
      both("saveAnswer", { incidentId: openRepair(cafe)!.id, staffId: staff[name], asked: [{ shiftId, givesUp }], reply: "yes" }),
    saidYes: () => openRepair(cafe)!.answers.map(({ staffId }) => cafe.staff.find(({ id }) => id === staffId)!.name),
    change: (changes: { shiftId: Id; staffId: Id }[], uncovered: Id[] = []) =>
      both("applyRepair", {
        ...{ id: crypto.randomUUID(), incidentId: openRepair(cafe)!.id, changes, uncovered, provenBest: true },
        versions: Object.entries(cafe.versions).map(([week, version]) => ({ week, version })),
      }),
    byHand: (shiftId: Id, over: Partial<Place>) =>
      both("changeShifts", { week: find(shiftId).week, changes: [{ before: place(shiftId), after: { ...place(shiftId), ...over } }] }),
    add: (week: string, after: Omit<Place, "id" | "skillIds">) =>
      both("changeShifts", { week, changes: [{ before: null, after: { id: crypto.randomUUID(), skillIds: [cafe.skills[0].id], ...after } }] }),
  };
}

test("the demo agrees about promises that hang on each other", async () => {
  const { both, staff, repair, shiftOf, whoIsOn, isOut, say, saidYes, change, byHand, add, cafe } = await sideBySide();
  const day = (index: number) => addDays(thisWeek, 7 + index);
  const [sam, jo, morgan, priya] = [shiftOf("Sam", day(2)), shiftOf("Jo", day(2)), shiftOf("Morgan", day(2)), shiftOf("Priya", day(1))];
  /** Jo covers for Sam, Morgan for Jo, and Charlie for Morgan. */
  async function promise() {
    expect(await say("Jo", sam, jo)).toBe("ok");
    expect(await say("Morgan", jo, morgan)).toBe("ok");
    expect(await say("Charlie", morgan)).toBe("ok");
    expect(saidYes()).toEqual(["Jo", "Morgan", "Charlie"]);
  }
  expect(await isOut("Sam", sam)).toBe("ok");
  // Nobody is needed any more if one of them changes, wherever it is.
  for (const shiftId of [sam, jo]) {
    await promise();
    expect(await byHand(shiftId, { to: 15 * 60 + 30 })).toBe("ok");
    expect(saidYes()).toEqual([]);
  }
  await promise();
  expect(await byHand(morgan, { to: 17 * 60 + 30 })).toBe("ok");
  expect(saidYes()).toEqual(["Jo"]);
  expect(await both("startAgain", repair().id)).toBe("ok");

  // Morgan is still needed if Jo turns out to be away from their own shift as well.
  expect(await isOut("Priya", priya)).toBe("ok");
  expect(await say("Jo", priya, jo)).toBe("ok");
  expect(await say("Morgan", jo, morgan)).toBe("ok");
  expect(await isOut("Jo", jo)).toBe("ok");
  expect(await byHand(priya, { to: 20 * 60 })).toBe("ok");
  expect(saidYes()).toEqual(["Morgan"]);

  // Coming in after all doesn't put anyone in two places at once.
  const { out } = repair();
  expect(await change([], [sam, jo, priya, morgan])).toBe("ok");
  expect([sam, jo, priya].map(whoIsOn)).toEqual([undefined, undefined, undefined]);
  expect(await add(day(0), { staffId: staff.Sam, day: 2, from: 12 * 60, to: 16 * 60 })).toBe("ok");
  for (const { id } of out) expect(await both("cancelOut", [id])).toBe("ok");
  expect([sam, jo, priya].map(whoIsOn)).toEqual([undefined, "Jo", "Priya"]);
  expect(cafe().repairs.at(-1)!.steps.filter(({ kind }) => kind === "back")).toHaveLength(3);
});

test("the demo agrees about copying a week, and about someone who has left", async () => {
  const { both, staff, cafe, whoIsOn, byHand, add } = await sideBySide();
  const [from, to] = [addDays(thisWeek, 7), addDays(thisWeek, 14)];
  // Jo is away for all of it, and Sam is on a night shift that runs into Monday.
  expect(await both("addTimeAway", { staffId: staff.Jo, from: to, to: addDays(to, 6) })).toBe("ok");
  expect(await add(from, { staffId: staff.Sam, day: 6, from: 22 * 60, to: 34 * 60 })).toBe("ok");
  expect(await both("copyLastWeek", to)).toBe("ok");
  const copied = (name: string) => cafe().shifts.filter(({ week, staffId }) => week === to && staffId === staff[name]).length;
  const before = (name: string) => cafe().shifts.filter(({ week, staffId }) => week === from && staffId === staff[name]).length;
  expect([copied("Jo"), copied("Sam"), copied("Priya")]).toEqual([0, before("Sam") - 1, before("Priya")]);

  // Whoever has left stays on what they've worked, and that can still be changed.
  const worked = cafe().shifts.find(({ week, start, staffId }) => week === thisWeek && start <= Date.now() && staffId);
  if (!worked) return; // It's early on a Monday.
  const { staffId, id } = worked;
  expect(await both("removePerson", staffId!)).toBe("ok");
  expect(await byHand(id, { skillIds: [cafe().skills[1].id] })).toBe("ok");
  expect(whoIsOn(id)).toBe("Removed");
  expect(await add(thisWeek, { staffId, day: 6, from: 0, to: 60 })).toBe(why.gone);
});

test("the demo agrees about shifts that start or finish while cover is being found", async () => {
  const { both, staff, cafe, repair, shiftOf, whoIsOn, isOut, say, change } = await sideBySide(addDays(thisWeek, 7));
  // Time can't pass here, so the shifts move instead. These are hours from now.
  const hours = (from: number, to: number) => ({ start: Date.now() + from * 60 * 60_000, end: Date.now() + to * 60 * 60_000 });
  const save = (table: "shifts" | "absences", id: Id, { start, end }: Range) =>
    inTransaction((db) => db.query(`update ${table} set during = tstzrange($2, $3) where id = $1`, [id, iso(start), iso(end)]));
  async function move(shiftId: Id, time: Range) {
    Object.assign(cafe().shifts.find(({ id }) => id === shiftId)!, time);
    await save("shifts", shiftId, time);
  }
  async function moveOut(time: Range) {
    const [out] = repair().out;
    out.range = time;
    await save("absences", out.id, time);
    return out.id;
  }
  const [lee, finn, kai, dee, empty] = ["Lee", "Finn", "Kai", "Dee", "nobody"].map((name) => shiftOf(name));

  // Nobody can say yes to a shift once it has started, or give one up. An earlier yes still counts.
  await move(lee, hours(1, 3));
  expect(await isOut("Lee", lee)).toBe("ok");
  expect(await both("wantCover", [empty])).toBe("ok");
  expect(await say("Charlie", lee)).toBe("ok");
  await moveOut(hours(-4, 4));
  await move(lee, hours(-1, 2));
  await move(finn, hours(-1, 1));
  expect(await say("Robin", lee)).toBe(why.started);
  expect(await say("Finn", empty, finn)).toBe(why.started);
  expect(await both("wantCover", [lee])).toBe(why.started);
  expect(await isOut("Finn", finn)).toBe(why.started);
  expect(await change([{ shiftId: lee, staffId: staff.Charlie }], [empty])).toBe("ok");
  expect(whoIsOn(lee)).toBe("Charlie");

  // While a shift is still going on, whoever was out can go back on it.
  await move(kai, hours(1, 3));
  expect(await isOut("Kai", kai)).toBe("ok");
  let out = await moveOut(hours(-4, 4));
  await move(kai, hours(-1, 2));
  expect(await change([])).toBe(why.outOfDate);
  expect(await change([], [kai])).toBe("ok");
  expect(whoIsOn(kai)).toBeUndefined();
  expect(await both("cancelOut", [out])).toBe("ok");
  expect(whoIsOn(kai)).toBe("Kai");

  // Once it's over, it was left empty for good.
  await move(dee, hours(1, 3));
  expect(await isOut("Dee", dee)).toBe("ok");
  out = await moveOut(hours(-4, 4));
  await move(dee, hours(-3, -1));
  expect(await change([])).toBe("ok");
  expect(whoIsOn(dee)).toBeUndefined();
  expect(await both("cancelOut", [out])).toBe("ok");
  expect(whoIsOn(dee)).toBeUndefined();
});

test("every kind of change was really made", () => {
  if (process.env.SEEDS) console.log(Object.fromEntries([...tally].sort()));
  const worked = new Set([...tally.keys()].flatMap((outcome) => (outcome.endsWith(" ok") ? outcome.split(" ")[0] : [])));
  expect(Object.keys(amounts).filter((name) => !worked.has(name))).toEqual([]);
});

test("the demo agrees about the nights when the clocks change", async () => {
  const cafe = await open(0);
  const skillIds = [cafe.skills[0].id];
  let refused = 0;
  for (const week of clockWeeks)
    for (let from = 0; from <= 180; from += 30)
      for (const length of [30, 60, 90, 480]) {
        const after = { id: crypto.randomUUID(), skillIds, staffId: null, day: 6, from, to: from + length };
        const input = { week, changes: [{ before: null, after }] };
        const about = `${week}, ${from} to ${from + length}`;
        const inApp = await appRota.changeShifts(input);
        if (inApp.ok) demoRota.changeShifts(cafe, Date.now(), input);
        else {
          refused++;
          expect(() => demoRota.changeShifts(structuredClone(cafe), Date.now(), input), about).toThrow(inApp.message);
        }
      }
  expect(refused).toBeGreaterThan(0);
  expect(await fromDemo(cafe, [])).toEqual(await fromDatabase([]));
});

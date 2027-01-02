import type * as server from "@/lib/team";
import { isEmail, isPhone, Refusal, why } from "@/rota/checks";
import type { Id } from "@/solver/types";
import { bumpWeeks, personIn, type Cafe } from "./cafe";
import { leaveRepairs } from "./repairs";

/**
 * Changing the demo's team: what lib/team.ts does, on the browser's copy. Each of these changes
 * `cafe`, or throws a Refusal. The boxes on the page already stop anything that's too long.
 */

/** What was typed, unless it was only spaces. */
function typed(text: string, problem: string) {
  const clean = text.trim();
  if (!clean) throw new Refusal(problem);
  return clean;
}
const minutes = (hours: number) => Math.round(hours * 60);

function mustFind<T>(found: T | undefined): T {
  if (!found) throw new Refusal(why.gone);
  return found;
}

// ---------- Team ----------

export function saveTeam({ team }: Cafe, _now: number, input: server.TeamInput) {
  const name = typed(input.name, why.teamName);
  // The cafe always has shifts, and they're saved as exact moments, so they would all move.
  if (input.timezone !== team.timezone) throw new Refusal(why.zoneInUse);
  Object.assign(team, {
    name,
    min_rest_minutes: minutes(input.restHours),
    max_week_minutes: minutes(input.weekHours),
    staff_weeks_ahead: input.weeksAhead ?? team.staff_weeks_ahead,
  });
}

// ---------- Skills ----------

function mustBeNew({ skills }: Cafe, name: string, skillId?: Id) {
  const isSame = (other: string) => other.toLowerCase() === name.toLowerCase();
  if (skills.some((skill) => skill.id !== skillId && isSame(skill.name))) throw new Refusal(why.sameSkill);
}

export function addSkill(cafe: Cafe, _now: number, input: string) {
  const name = typed(input, why.skillName);
  mustBeNew(cafe, name);
  cafe.skills.push({ id: crypto.randomUUID(), name });
}

export function renameSkill(cafe: Cafe, _now: number, skillId: Id, input: string) {
  const name = typed(input, why.skillName);
  const skill = mustFind(cafe.skills.find(({ id }) => id === skillId));
  mustBeNew(cafe, name, skillId);
  skill.name = name;
}

export function removeSkill(cafe: Cafe, _now: number, skillId: Id) {
  mustFind(cafe.skills.find(({ id }) => id === skillId));
  if (cafe.shifts.some(({ skillIds }) => skillIds.includes(skillId))) throw new Refusal(why.skillInUse);
  cafe.skills = cafe.skills.filter(({ id }) => id !== skillId);
  for (const person of cafe.staff) person.skillIds = person.skillIds.filter((id) => id !== skillId);
}

// ---------- Staff ----------

export function savePerson(cafe: Cafe, now: number, input: server.PersonInput) {
  const name = typed(input.name, why.personName);
  const [phone, email] = [input.phone.trim(), input.email.trim()];
  if (email && !isEmail(email)) throw new Refusal(why.email);
  if (phone && !isPhone(phone)) throw new Refusal(why.phone);
  const before = input.id ? mustFind(personIn(cafe, input.id)) : undefined;
  if (!input.skillIds.every((id) => cafe.skills.some((skill) => skill.id === id))) throw new Refusal(why.skillGone);
  const details = {
    name,
    phone: phone || null,
    email: email || null,
    // The date they agreed is kept, unless they take it back.
    agreedAt: input.agreed ? (before?.agreedAt ?? now) : null,
    maxWeekMinutes: minutes(input.weekHours),
    skillIds: [...new Set(input.skillIds)],
  };
  if (before) Object.assign(before, details);
  else cafe.staff.push({ id: crypto.randomUUID(), ...details, link: null, active: true });
}

/** Clears everything personal. Their shifts that haven't started yet need someone new. */
export function removePerson(cafe: Cafe, now: number, staffId: Id) {
  Object.assign(mustFind(personIn(cafe, staffId)), {
    active: false,
    name: "Removed",
    phone: null,
    email: null,
    agreedAt: null,
    link: null,
    skillIds: [],
  });
  cafe.away = cafe.away.filter((time) => time.staffId !== staffId);
  leaveRepairs(cafe, now, staffId);
  const freed = cafe.shifts.filter((shift) => shift.staffId === staffId && shift.start > now);
  for (const shift of freed) shift.staffId = null;
  bumpWeeks(cafe, freed.map(({ week }) => week));
}

export function makeStaffLink(cafe: Cafe, now: number, staffId: Id) {
  const token = crypto.randomUUID();
  mustFind(personIn(cafe, staffId)).link = { token, madeAt: now };
  return { token };
}

export function turnOffStaffLink(cafe: Cafe, _now: number, staffId: Id) {
  mustFind(personIn(cafe, staffId)).link = null;
}

// ---------- Managers and invites ----------

export function createInvite(cafe: Cafe, now: number) {
  const expires = new Date(now + 7 * 24 * 60 * 60_000).toISOString();
  cafe.invites = cafe.invites.filter(({ expires_at }) => Date.parse(expires_at) > now);
  cafe.invites.push({ id: crypto.randomUUID(), created_by: cafe.you, expires_at: expires });
  return { token: crypto.randomUUID() };
}

export function cancelInvite(cafe: Cafe, _now: number, inviteId: Id) {
  mustFind(cafe.invites.find(({ id }) => id === inviteId));
  cafe.invites = cafe.invites.filter(({ id }) => id !== inviteId);
}

export function removeManager(cafe: Cafe, _now: number, userId: string) {
  mustFind(cafe.managers.find(({ user_id }) => user_id === userId));
  if (userId === cafe.you)
    throw new Refusal("You need to stay, or there’d be no demo left. In the app, you could leave.");
  cafe.managers = cafe.managers.filter(({ user_id }) => user_id !== userId);
  cafe.invites = cafe.invites.filter(({ created_by }) => created_by !== userId);
}

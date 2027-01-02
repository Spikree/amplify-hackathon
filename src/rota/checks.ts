/**
 * Why a change wasn't saved, in words for the manager. The server and the demo both check changes,
 * so this keeps them saying the same thing.
 */

/** Stops a change and undoes all of it. The message is shown to the manager. */
export class Refusal extends Error {}

export const why = {
  gone: "That isn’t there any more. Reload the page.",

  // The team
  teamName: "Enter a team name, in 80 characters or fewer.",
  zoneInUse: "The time zone can’t change now, because your rota already uses it.",
  skillName: "Enter a skill, in 40 characters or fewer.",
  sameSkill: "You already have that skill.",
  skillInUse: "Shifts on the rota still need this skill, so it can’t be removed.",
  skillGone: "One of those skills has been removed. Reload the page.",
  personName: "Enter a name, in 80 characters or fewer.",
  phone: "Enter a phone number using digits, spaces and an optional + at the start.",
  email: "Enter an email address, like alex@example.com.",
  onlyManager: "You’re the only manager. Invite someone else before you leave.",

  // The rota
  weekOver: "That week is over, so it can’t be changed.",
  tooFarAhead: "You can plan up to a year ahead.",
  tooManyShifts: "A week can have up to 1,000 shifts.",
  sameTimes: "Enter different start and finish times.",
  clocksChange: "The clocks change that night, so those times don’t work. Try different ones.",
  changedElsewhere: "That shift was changed somewhere else, so nothing was saved. This is how it is now.",
  busy: (name: string, day: string) => `${name} is already working at that time on ${day}.`,
  alreadyPlanned: "This week already has shifts, so nothing was copied.",
  nothingToCopy: "Last week has nothing to copy.",

  // Time away
  noDate: "Choose a date.",
  daysBackwards: "The last day can’t be before the first.",
  tooLong: "Enter up to a year at a time.",
  daysOver: "Those days are over. Choose days still to come.",

  // Finding cover
  started: "That shift has already started. You can still change it by hand.",
  outOfDate: "The rota or team has changed since this was worked out, so nothing was saved.",
  notAgreed: "Not everyone has said yes to this yet, so nothing was saved.",
  sorted: "This has already been sorted out. Here’s the rota as it is now.",
  notOnShift: "They aren’t on that shift any more, so nothing was saved.",
  filled: "Someone is on that shift now, so nothing was saved.",
  isOut: (name: string) => `${name} is out then, so they can’t cover.`,
  saidYes: (name: string) => `${name} has already said yes to that shift.`,
};

/** The most shifts in one week. The data API gives back no more than this at once. */
export const MOST_SHIFTS = 1000;

export const isPhone = (text: string) => /^\+?[\d\s().-]{5,29}$/.test(text);
export const isEmail = (text: string) => /^\S+@\S+\.\S+$/.test(text);

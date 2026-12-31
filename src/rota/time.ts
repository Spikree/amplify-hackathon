import type { Range } from "@/solver/types";

/**
 * Days and clock times in a team's time zone.
 *
 * A "day" is text like "2027-01-04". A "clock time" is minutes after midnight on some day, so
 * 1560 is 2am the next morning. The database stores real instants, which `wall` turns into both.
 */
export const DAY = 24 * 60;
const MINUTE = 60_000;

export const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
// Written out, because browsers and servers shorten month names differently.
const months = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const formats = new Map<string, Intl.DateTimeFormat>();
function formatFor(zone: string) {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
    formats.set(zone, format);
  }
  return format;
}

/** What the clock on the wall says at this instant, written as if it were UTC. */
export function wall(time: number, zone: string): number {
  const part = Object.fromEntries(
    formatFor(zone).formatToParts(time).map(({ type, value }) => [type, Number(value)]),
  );
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute);
}

const startOf = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayOf = (wallTime: number) => new Date(wallTime).toISOString().slice(0, 10);

/** The day it is at this instant. */
export const dayAt = (time: number, zone: string) => dayOf(wall(time, zone));
export const addDays = (day: string, count: number) => dayOf(startOf(day) + count * DAY * MINUTE);
/** Monday is 0. */
export const weekdayOf = (day: string) => (new Date(startOf(day)).getUTCDay() + 6) % 7;
export const mondayOf = (day: string) => addDays(day, -weekdayOf(day));

/** An instant, as clock minutes after midnight at the start of `day`. */
export const minutesInto = (day: string, time: number, zone: string) =>
  (wall(time, zone) - startOf(day)) / MINUTE;

/**
 * The instant when the clock on the wall reads `minutes` after midnight on `day`: the opposite of
 * `minutesInto`. In the hour when the clocks change, the database has the last word.
 */
export function instantAt(day: string, minutes: number, zone: string) {
  const reading = startOf(day) + minutes * MINUTE;
  // How far a clock is from UTC depends on the instant, so guess first, then correct the guess.
  const guess = reading - (wall(reading, zone) - reading);
  return reading - (wall(guess, zone) - guess);
}

/** "07:30" as minutes. */
export function minutesOf(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

/** Minutes as "07:30", for a time box. */
export const timeInput = (minutes: number) =>
  [Math.floor((minutes % DAY) / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");

/** 7am, 12pm or 9:30pm. */
export function clock(minutes: number) {
  const time = minutes % DAY;
  if (time === 0) return "midnight";
  const hour = Math.floor(time / 60);
  const past = time % 60;
  return `${hour % 12 || 12}${past ? `:${String(past).padStart(2, "0")}` : ""}${hour < 12 ? "am" : "pm"}`;
}

export const hoursWords = (from: number, to: number) => `${clock(from)} to ${clock(to)}`;

/** "Monday 4 January" */
export function dayWords(day: string) {
  const [, month, date] = day.split("-").map(Number);
  return `${dayNames[weekdayOf(day)]} ${date} ${months[month - 1]}`;
}

/** "4 to 10 January 2027", leaving out whatever would be said twice. */
export function dateWords(first: string, last: string) {
  const [year, month] = first.split("-");
  const words = (day: string, withMonth: boolean, withYear: boolean) => {
    const [y, m, d] = day.split("-").map(Number);
    return `${d}${withMonth ? ` ${months[m - 1]}` : ""}${withYear ? ` ${y}` : ""}`;
  };
  if (first === last) return words(last, true, true);
  const sameYear = last.startsWith(year);
  return `${words(first, !last.startsWith(`${year}-${month}`), !sameYear)} to ${words(last, true, true)}`;
}

/**
 * "Monday 4 January, 9am to 5pm", or only the days once it's a whole day or more. Night shifts
 * run into the next morning, which doesn't make that another day. Inside a sentence it starts
 * with "on" or "from".
 */
export function rangeWords({ start, end }: Range, zone: string, inside = false) {
  const first = dayAt(start, zone);
  const [from, to] = [minutesInto(first, start, zone), minutesInto(first, end, zone)];
  const partOfDay = to - from < DAY;
  const last = partOfDay ? first : addDays(first, Math.floor((to - DAY / 2) / DAY));
  if (first !== last) return `${inside ? "from " : ""}${dayWords(first)} to ${dayWords(last)}`;
  return `${inside ? "on " : ""}${dayWords(first)}${partOfDay ? `, ${hoursWords(from, to)}` : ""}`;
}

/** Reads a time range from the database, like `["2027-01-04 09:00:00+00","…")`. */
export function parseRange(text: string): Range {
  const [start, end] = text
    .replace(/[[\]()"]/g, "")
    .split(",")
    .map((time) => Date.parse(time.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")));
  return { start, end };
}

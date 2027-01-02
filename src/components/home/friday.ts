import type { StaticImageData } from "next/image";
import alex from "@/images/home/face-alex.jpg";
import charlie from "@/images/home/face-charlie.jpg";
import jo from "@/images/home/face-jo.jpg";
import robin from "@/images/home/face-robin.jpg";
import sam from "@/images/home/face-sam.jpg";

/**
 * One worked example for the home page: a made-up cafe on a made-up Friday.
 * The repair is written by hand here. The demo has the real solver.
 */

/** The repair plays out in this order. */
const stages = ["normal", "out", "freed", "covered"] as const;
export type Stage = (typeof stages)[number];

export type PersonId = "sam" | "jo" | "alex" | "robin" | "charlie";
type Hours = { start: number; end: number };

export type Person = {
  id: PersonId;
  name: string;
  skills: string;
  face: StaticImageData;
  /** When they're free, if they've said it's OK to ask them about cover. */
  free?: Hours;
};

export const people: Person[] = [
  { id: "sam", name: "Sam", skills: "Keys, till", face: sam },
  { id: "jo", name: "Jo", skills: "Keys, till", face: jo },
  { id: "alex", name: "Alex", skills: "Kitchen", face: alex },
  { id: "robin", name: "Robin", skills: "Till", face: robin },
  { id: "charlie", name: "Charlie", skills: "Till", face: charlie, free: { start: 12, end: 18 } },
];

export type Shift = Hours & {
  id: string;
  job: "Opens up" | "Till" | "Kitchen";
  usual: PersonId;
  /** Who takes the shift over, and the stage at which they do. */
  cover?: { by: PersonId; from: Stage };
};

export const shifts: Shift[] = [
  { id: "open", job: "Opens up", start: 7, end: 13, usual: "sam", cover: { by: "jo", from: "covered" } },
  { id: "late", job: "Till", start: 12, end: 18, usual: "jo", cover: { by: "charlie", from: "freed" } },
  { id: "kitchen", job: "Kitchen", start: 7.5, end: 14, usual: "alex" },
  { id: "till", job: "Till", start: 9, end: 15, usual: "robin" },
];

export const dayStart = 7;
export const dayEnd = 18;

export const nameOf = (id: PersonId) => people.find((person) => person.id === id)!.name;

/** Who has taken this shift over by now, if anyone. */
export function coverFor({ cover }: Shift, stage: Stage): PersonId | undefined {
  return cover && stages.indexOf(stage) >= stages.indexOf(cover.from) ? cover.by : undefined;
}

export const workerFor = (shift: Shift, stage: Stage) => coverFor(shift, stage) ?? shift.usual;

export function clock(hour: number) {
  const minutes = Math.round((hour % 1) * 60);
  return `${String(Math.floor(hour)).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export const story: Record<Stage, string> = {
  normal: "Sam can’t come in. Who can open up?",
  out: "Sam’s out. Nobody free has keys.",
  freed: "Charlie takes Jo’s shift, so Jo is free.",
  covered: "Jo opens up. That’s two people to call.",
};

export const photoCaption: Record<Stage, string> = {
  normal: "Sam opens up at 07:00",
  out: "Nobody opens up at 07:00",
  freed: "Nobody opens up at 07:00",
  covered: "Jo opens up at 07:00",
};

/** The two people who can fix it: what's in the way first, then what to ask them. */
export const helpers = [
  {
    name: "Jo",
    phone: "07700 900142",
    problem: ["Has keys, so could open up.", "But is on the till from 12:00."],
    ask: ["Open up, 07:00 to 13:00.", "Has keys, and has had 15 hours’ rest."],
  },
  {
    name: "Charlie",
    phone: "07700 900367",
    problem: ["Free today, and it’s OK to ask.", "But has no keys, so can’t open up."],
    ask: ["Take Jo’s till shift, 12:00 to 18:00.", "Knows the till, and has hours left this week."],
  },
];

import type { StaticImageData } from "next/image";
import alex from "@/images/home/face-alex.jpg";
import charlie from "@/images/home/face-charlie.jpg";
import jo from "@/images/home/face-jo.jpg";
import robin from "@/images/home/face-robin.jpg";
import sam from "@/images/home/face-sam.jpg";

/**
 * One worked example for the home page: a made-up cafe on a made-up Friday.
 * The repair is written by hand here. The real solver arrives with /demo.
 */

export type Stage = "normal" | "out" | "covered";
export type PersonId = "sam" | "jo" | "alex" | "robin" | "charlie";

export const people: { id: PersonId; name: string; face: StaticImageData }[] = [
  { id: "sam", name: "Sam", face: sam },
  { id: "jo", name: "Jo", face: jo },
  { id: "alex", name: "Alex", face: alex },
  { id: "robin", name: "Robin", face: robin },
  { id: "charlie", name: "Charlie", face: charlie },
];

export type Shift = {
  id: string;
  job: "Opens up" | "Till" | "Kitchen";
  start: number;
  end: number;
  usual: PersonId;
  /** Who has it once Sam's absence is covered. */
  cover?: PersonId;
};

export const shifts: Shift[] = [
  { id: "open", job: "Opens up", start: 7, end: 13, usual: "sam", cover: "jo" },
  { id: "late", job: "Till", start: 12, end: 18, usual: "jo", cover: "charlie" },
  { id: "kitchen", job: "Kitchen", start: 7.5, end: 14, usual: "alex" },
  { id: "till", job: "Till", start: 9, end: 15, usual: "robin" },
];

export const dayStart = 7;
export const dayEnd = 18;

export const nameOf = (id: PersonId) =>
  people.find((person) => person.id === id)!.name;

export const workerFor = (shift: Shift, stage: Stage): PersonId =>
  stage === "covered" && shift.cover ? shift.cover : shift.usual;

export function clock(hour: number) {
  const minutes = Math.round((hour % 1) * 60);
  return `${String(Math.floor(hour)).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export const calls = [
  {
    name: "Jo",
    phone: "07700 900142",
    ask: "Open up, 07:00 to 13:00",
    why: "Jo has keys, and finished at 16:00 yesterday, so still gets 11 hours’ rest.",
  },
  {
    name: "Charlie",
    phone: "07700 900367",
    ask: "Take Jo’s till shift, 12:00 to 18:00",
    why: "Charlie is trained on the till and offered to do extra this afternoon.",
  },
];

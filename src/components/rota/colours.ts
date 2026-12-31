import type { RotaTeam } from "@/rota/week";
import type { Id } from "@/solver/types";

const colours = [
  "bg-shift-yellow",
  "bg-shift-blue text-white",
  "bg-shift-green text-white",
  "bg-shift-orange",
  "bg-shift-purple text-white",
  "bg-shift-sky",
];

/** A skill keeps its colour all week. Its name is always there too, because colours run out. */
export const colourOf = ({ skills }: RotaTeam, skillId: Id) =>
  colours[skills.findIndex(({ id }) => id === skillId) % colours.length] ?? "bg-muted";

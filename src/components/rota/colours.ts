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

/**
 * A skill keeps its colour all week, and a shift that needs several has the colour of the one the
 * team lists first. The names are always there too, because colours run out.
 */
export const colourOf = ({ skills }: RotaTeam, ...skillIds: Id[]) =>
  colours[skills.findIndex(({ id }) => skillIds.includes(id)) % colours.length] ?? "bg-muted";

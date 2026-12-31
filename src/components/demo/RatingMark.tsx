import type { StressRating } from "@/solver/stress";

/** Each rating has a sign and words as well as a colour. */
export const ratings: Record<StressRating, { sign: string; words: string; colour: string }> = {
  safe: { sign: "✓", words: "One call fixes it", colour: "bg-shift-green text-white" },
  fragile: { sign: "!", words: "Takes two or more calls", colour: "bg-shift-yellow text-foreground" },
  breaks: { sign: "✕", words: "Leaves a gap", colour: "bg-shift-red text-white" },
  unknown: { sign: "?", words: "Ran out of time", colour: "bg-muted-foreground text-white" },
};

export function RatingMark({ rating }: { rating: StressRating }) {
  const { sign, words, colour } = ratings[rating];
  return (
    <span className={`grid size-6 shrink-0 place-items-center rounded-full text-sm font-bold ${colour}`}>
      <span aria-hidden="true">{sign}</span>
      <span className="sr-only">{words}. </span>
    </span>
  );
}

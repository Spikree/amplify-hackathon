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

/** What the marks on the chart mean. */
export const HowToReadRatings = () => (
  <>
    <h2 className="text-heading">What if one person was out?</h2>
    <p className="max-w-[46rem] pt-1 text-muted-foreground">
      Each name shows what would happen if they couldn’t come in that day. A weak spot is a gap in the rota, not in
      the person.
    </p>
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 pt-3 text-sm font-medium">
      {(["safe", "fragile", "breaks"] as const).map((rating) => (
        <li key={rating} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`grid size-6 place-items-center rounded-full font-bold ${ratings[rating].colour}`}
          >
            {ratings[rating].sign}
          </span>
          {ratings[rating].words}
        </li>
      ))}
    </ul>
  </>
);

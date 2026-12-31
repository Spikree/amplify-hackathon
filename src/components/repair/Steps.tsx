/** The repair in plain sentences, numbered like the new names on the chart. */
export function Steps({
  lines,
  empty,
}: {
  lines: { shiftId: string; text: string }[];
  /** Shifts nobody can cover, in words. */
  empty: { shiftId: string; text: string }[];
}) {
  return (
    <ol className="flex flex-col gap-2 pt-3">
      {lines.map(({ shiftId, text }, i) => (
        <li key={shiftId} className="flex gap-2.5">
          {/* Ties the sentence to the shift that moved. */}
          <span
            aria-hidden="true"
            className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground"
          >
            {i + 1}
          </span>
          <span className="min-w-0 wrap-anywhere">{text}</span>
        </li>
      ))}
      {empty.map(({ shiftId, text }) => (
        <li key={shiftId} className="font-semibold wrap-anywhere text-destructive">
          Still empty: {text}.
        </li>
      ))}
    </ol>
  );
}

/** Some shifts one person could take together. Bit 0 of `shifts` is the first shift, and so on. */
export type Offer = { person: number; shifts: number; cost: number };
/** Who takes each shift, or -1 if nobody does. */
export type Share = { cost: number; who: number[] };

/** Cheapest first, then whoever comes first for the earliest shift that differs. */
function compare(a: Share, b: Share) {
  if (a.cost !== b.cost) return a.cost - b.cost;
  const at = a.who.findIndex((person, i) => person !== b.who[i]);
  return at < 0 ? 0 : a.who[at] - b.who[at];
}

/**
 * The cheapest ways to share out `count` shifts, for every set of shifts that could be covered.
 * `offers` has one list for each person, and they take one offer at most. People are added one at
 * a time, and only the best `keep` ways to cover each set are carried on, so it's exact and quick.
 */
export function shareOut(count: number, offers: Offer[][], keep: number): Share[][] {
  const nobody = { cost: 0, who: Array<number>(count).fill(-1) };
  let ways: Share[][] = Array.from({ length: 1 << count }, (_, covered) => (covered ? [] : [nobody]));
  for (const own of offers) {
    const next = ways.map((list) => [...list]);
    for (const { person, shifts, cost } of own) {
      for (let covered = 0; covered < ways.length; covered++) {
        if (covered & shifts) continue;
        const list = next[covered | shifts];
        for (const way of ways[covered]) {
          const worst = list[keep - 1];
          if (worst && way.cost + cost > worst.cost) break;
          const who = way.who.map((before, i) => (shifts & (1 << i) ? person : before));
          list.push({ cost: way.cost + cost, who });
          list.sort(compare);
          if (list.length > keep) list.pop();
        }
      }
    }
    ways = next;
  }
  return ways;
}

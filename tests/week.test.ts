import { describe, expect, it } from "vitest";
import { addDays, clock, dateWords, dayAt, hoursWords, instantAt, minutesInto, mondayOf, parseRange, rangeWords, wall } from "@/rota/time";
import { chartHours, findProblems, intoLines, placeShifts, type RotaShift, type RotaTeam } from "@/rota/week";

const LONDON = "Europe/London";
const WEEK = "2027-01-04";
let made = 0;

/** A shift from UTC times, which are also London's in January. */
const shift = (start: string, end: string, staffId: string | null = "jo", skillId = "till"): RotaShift => ({
  id: `s${++made}`,
  week: mondayOf(start.slice(0, 10)),
  skillIds: [skillId],
  staffId,
  start: Date.parse(`${start}:00Z`),
  end: Date.parse(`${end}:00Z`),
});
const team = (over: Partial<RotaTeam> = {}): RotaTeam => ({
  zone: LONDON,
  minRestMinutes: 660,
  skills: [{ id: "till", name: "Till" }, { id: "keys", name: "Keys" }],
  staff: [
    { id: "jo", name: "Jo", skillIds: ["till"], maxWeekMinutes: 40 * 60, away: [], canAsk: true },
    { id: "sam", name: "Sam", skillIds: ["till", "keys"], maxWeekMinutes: 40 * 60, away: [], canAsk: true },
  ],
  hours: [],
  ...over,
});
const every = (opens: string, closes: string, days = [1]) => days.map((weekday) => ({ weekday, opens, closes }));
const problems = (shifts: RotaShift[], over: Partial<RotaTeam> = {}, now = 0, week = WEEK) =>
  findProblems({ week, team: team(over), shifts: placeShifts(shifts, week, LONDON), now });
const texts = (...given: Parameters<typeof problems>) => problems(...given).map(({ text }) => text);

describe("time", () => {
  it("reads the clock on the wall, in summer and winter", () => {
    expect(new Date(wall(Date.UTC(2027, 0, 4, 9), LONDON)).toISOString()).toBe("2027-01-04T09:00:00.000Z");
    expect(new Date(wall(Date.UTC(2027, 6, 5, 8), LONDON)).toISOString()).toBe("2027-07-05T09:00:00.000Z");
    expect(new Date(wall(Date.UTC(2027, 0, 4, 0), "Asia/Kolkata")).toISOString()).toBe("2027-01-04T05:30:00.000Z");
    // Midnight is 00:00, never 24:00.
    expect(new Date(wall(Date.UTC(2027, 0, 4, 0), LONDON)).toISOString()).toBe("2027-01-04T00:00:00.000Z");
  });

  it("finds today and Monday in the team's time zone", () => {
    const late = Date.UTC(2027, 0, 3, 23, 30); // Sunday in London, already Monday in Paris.
    expect(dayAt(late, LONDON)).toBe("2027-01-03");
    expect(dayAt(late, "Europe/Paris")).toBe("2027-01-04");
    expect(["2027-01-04", "2027-01-07", "2027-01-10"].map(mondayOf)).toEqual([WEEK, WEEK, WEEK]);
    expect(mondayOf("2027-01-03")).toBe("2026-12-28");
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
  });

  it("turns clock times into instants and back, whenever the clocks change", () => {
    const zones = [LONDON, "America/New_York", "Asia/Kolkata", "Australia/Lord_Howe", "Pacific/Auckland"];
    for (const zone of zones)
      for (const day of [WEEK, "2027-07-05", "2027-03-27", "2027-03-28", "2027-10-30", "2027-10-31"])
        for (const minutes of [0, 7 * 60 + 15, 12 * 60, 22 * 60, 30 * 60])
          expect([zone, day, minutesInto(day, instantAt(day, minutes, zone), zone)]).toEqual([zone, day, minutes]);
    expect(instantAt("2027-07-05", 9 * 60, LONDON)).toBe(Date.UTC(2027, 6, 5, 8));
  });

  it("writes times and dates the way people say them", () => {
    expect([0, 450, 720, 1290, 1440, 1560].map(clock)).toEqual(["midnight", "7:30am", "12pm", "9:30pm", "midnight", "2am"]);
    expect(hoursWords(420, 780)).toBe("7am to 1pm");
    expect(dateWords(WEEK, "2027-01-10")).toBe("4 to 10 January 2027");
    expect(dateWords("2027-01-25", "2027-02-01")).toBe("25 January to 1 February 2027");
    expect(dateWords("2026-12-28", "2027-01-03")).toBe("28 December 2026 to 3 January 2027");
    expect(dateWords(WEEK, WEEK)).toBe("4 January 2027");
  });

  it("says how long someone is out", () => {
    const words = (from: [string, number], to: [string, number]) =>
      rangeWords({ start: instantAt(...from, LONDON), end: instantAt(...to, LONDON) }, LONDON);
    expect(words([WEEK, 540], [WEEK, 1020])).toBe("Monday 4 January, 9am to 5pm");
    expect(words([WEEK, 1320], ["2027-01-05", 360])).toBe("Monday 4 January, 10pm to 6am");
    expect(words([WEEK, 0], ["2027-01-05", 0])).toBe("Monday 4 January");
    expect(words(["2027-01-06", 0], ["2027-01-11", 0])).toBe("Wednesday 6 January to Sunday 10 January");
    // A night shift at the end runs into the next morning.
    expect(words([WEEK, 0], ["2027-01-05", 360])).toBe("Monday 4 January");
    expect(words(["2027-01-06", 360], ["2027-01-11", 360])).toBe("Wednesday 6 January to Sunday 10 January");
    // The day the clocks go forward is an hour short.
    expect(words(["2027-03-28", 0], ["2027-03-29", 0])).toBe("Sunday 28 March");
  });
  it("reads the database's time ranges", () => {
    expect(parseRange('["2027-01-04 09:00:00+00","2027-01-04 17:30:00+00")')).toEqual({
      start: Date.UTC(2027, 0, 4, 9),
      end: Date.UTC(2027, 0, 4, 17, 30),
    });
    expect(parseRange('["2027-01-04 09:00:00+05:30","2027-01-04 17:00:00+05:30")').start).toBe(Date.UTC(2027, 0, 4, 3, 30));
  });
});

describe("the chart", () => {
  it("keeps a night shift on the day it starts", () => {
    const [night] = placeShifts([shift("2027-01-05T22:00", "2027-01-06T06:00")], WEEK, LONDON);
    expect(night).toMatchObject({ day: 1, from: 22 * 60, to: 30 * 60 });
  });

  it("shows clock times on the night the clocks change", () => {
    // 10pm to 6am when the clocks go forward: only 7 real hours.
    const [night] = placeShifts([shift("2027-03-27T22:00", "2027-03-28T05:00")], "2027-03-22", LONDON);
    expect(night).toMatchObject({ day: 5, from: 22 * 60, to: 30 * 60 });
  });

  it("puts people on the same shift together, and never overlaps two blocks", () => {
    const places = placeShifts(
      [
        shift("2027-01-04T09:00", "2027-01-04T17:00", "jo"),
        shift("2027-01-04T09:00", "2027-01-04T17:00", "sam"),
        shift("2027-01-04T09:00", "2027-01-04T17:00", "sam", "keys"),
        shift("2027-01-04T17:00", "2027-01-04T21:00", null),
      ],
      WEEK,
      LONDON,
    );
    const blocks = intoLines(places, (place) => `${place.skillIds} ${place.from} ${place.to}`);
    expect(blocks.map(({ line, items }) => [line, items.length])).toEqual([[0, 1], [1, 2], [0, 1]]);
    // Whatever order they come in, so nothing jumps about when the page loads again.
    const again = intoLines(places.toReversed(), (place) => `${place.skillIds} ${place.from} ${place.to}`);
    expect(again.map(({ key, line }) => [key, line])).toEqual(blocks.map(({ key, line }) => [key, line]));
  });

  it("shares out the space between shifts that overlap, and starts again after them", () => {
    const at = (from: number, to: number, skillId = "till") => ({ skillId, from, to });
    const share = (...items: ReturnType<typeof at>[]) =>
      intoLines(items, ({ skillId, from, to }) => `${skillId} ${from} ${to}`).map(({ line, lines }) => [line, lines]);
    // The third is after the first, but the second still runs into it.
    expect(share(at(7, 15), at(9, 17), at(15, 20))).toEqual([[0, 2], [1, 2], [0, 2]]);
    expect(share(at(7, 15), at(9, 17), at(17, 20))).toEqual([[0, 2], [1, 2], [0, 1]]);
    expect(share(at(9, 17), at(9, 17, "keys"), at(10, 12, "bar"), at(18, 20))).toEqual([[0, 3], [1, 3], [2, 3], [0, 1]]);
  });

  it("fits the opening hours and every shift", () => {
    expect(chartHours([], [])).toEqual({ from: 8, to: 18 });
    expect(chartHours([], every("07:30", "21:00"))).toEqual({ from: 7, to: 21 });
    expect(chartHours([], every("18:00", "02:00"))).toEqual({ from: 18, to: 26 });
    const [early] = placeShifts([shift("2027-01-04T06:15", "2027-01-04T10:00")], WEEK, LONDON);
    expect(chartHours([early], every("09:00", "17:00"))).toEqual({ from: 6, to: 17 });
    // Room to drag to, but never before midnight.
    expect(chartHours([early], every("09:00", "17:00"), 1)).toEqual({ from: 5, to: 18 });
    expect(chartHours([], every("00:00", "00:00"), 1)).toEqual({ from: 0, to: 25 });
    expect(chartHours([early], [], 1)).toEqual({ from: 5, to: 23 });
  });
});

describe("opening hours", () => {
  it("finds the time when nobody is working", () => {
    const day = [shift("2027-01-04T09:00", "2027-01-04T13:00"), shift("2027-01-04T14:00", "2027-01-04T20:00", "sam")];
    expect(texts(day, { hours: every("08:00", "21:00") })).toEqual([
      "Nobody is working from 8am to 9am on Monday",
      "Nobody is working from 1pm to 2pm on Monday",
      "Nobody is working from 8pm to 9pm on Monday",
    ]);
    expect(texts([shift("2027-01-04T07:00", "2027-01-04T22:00")], { hours: every("08:00", "21:00") })).toEqual([]);
  });

  it("doesn't count an empty place as someone working", () => {
    expect(texts([shift("2027-01-04T09:00", "2027-01-04T17:00", null)], { hours: every("09:00", "17:00") })).toEqual([
      "Nobody is working from 9am to 5pm on Monday",
      "Till on Monday, 9am to 5pm, needs someone",
    ]);
  });

  it("handles closing after midnight, and never closing", () => {
    const bar = every("18:00", "02:00");
    expect(texts([shift("2027-01-04T18:00", "2027-01-05T01:00")], { hours: bar })).toEqual([
      "Nobody is working from 1am to 2am on Monday",
    ]);
    const always = every("00:00", "00:00", [1, 2]);
    expect(texts([shift("2027-01-04T00:00", "2027-01-04T20:00")], { hours: always })).toEqual([
      "Nobody is working from 8pm to midnight on Monday",
      "Nobody is working all day on Tuesday",
    ]);
  });

  it("says it once when the same time is missing on several days", () => {
    const at = (...days: number[]) => problems([], { hours: every("09:00", "17:00", days) });
    expect(at(1, 3, 5)).toEqual([
      { kind: "gap", text: "Nobody is working from 9am to 5pm on Monday, Wednesday and Friday", days: [0, 2, 4], gap: { from: 540, to: 1020 } },
    ]);
    expect(at(1, 2, 3, 4, 5, 6, 7)[0].text).toBe("Nobody is working from 9am to 5pm every day");
  });

  it("counts a night shift that began the week before", () => {
    const sunday = shift("2027-01-03T20:00", "2027-01-04T08:00");
    expect(texts([sunday], { hours: every("00:00", "08:00") })).toEqual([]);
  });

  it("says nothing about days that are closed, or before hours are set", () => {
    expect(texts([shift("2027-01-05T09:00", "2027-01-05T17:00")], { hours: [] })).toEqual([]);
  });
});

describe("warnings", () => {
  it("names each broken rule once", () => {
    const shifts = [
      shift("2027-01-04T13:00", "2027-01-04T22:00"),
      shift("2027-01-05T07:00", "2027-01-05T15:00"),
      shift("2027-01-06T09:00", "2027-01-06T17:00", "jo", "keys"),
      shift("2027-01-07T09:00", "2027-01-07T17:00"),
      shift("2027-01-08T09:00", "2027-01-08T17:30"),
    ];
    const jo = { ...team().staff[0], away: [{ start: Date.UTC(2027, 0, 7), end: Date.UTC(2027, 0, 8) }] };
    expect(texts(shifts, { staff: [jo] })).toEqual([
      "Jo is away on Thursday, but is on Till from 9am to 5pm",
      "Jo only has 9 hours’ rest before Tuesday at 7am",
      "Jo doesn’t have Keys, for Wednesday from 9am to 5pm",
      "Jo has 41.5 hours this week, over their limit of 40",
    ]);
  });

  it("is happy exactly on each limit", () => {
    const shifts = [0, 1, 2, 3, 4].map((day) => shift(`2027-01-0${4 + day}T09:00`, `2027-01-0${4 + day}T17:00`));
    expect(texts(shifts)).toEqual([]);
    expect(texts([shift("2027-01-04T12:00", "2027-01-04T20:00"), shift("2027-01-05T07:00", "2027-01-05T12:00")])).toEqual([]);
  });

  it("checks rest against the weeks on either side, but not their hours", () => {
    const sunday = shift("2027-01-03T14:00", "2027-01-03T22:00");
    const monday = shift("2027-01-04T07:00", "2027-01-04T15:00");
    expect(texts([sunday, monday])).toEqual(["Jo only has 9 hours’ rest before Monday at 7am"]);
    const before = [1, 2, 3].map((day) => shift(`2027-01-0${day}T00:00`, `2027-01-0${day}T13:00`));
    expect(texts([...before, monday], { minRestMinutes: 0 })).toEqual([]);
  });

  it("counts real hours when the clocks change", () => {
    // 10pm to 6am is 7 hours when the clocks go forward, and 9 when they go back.
    const limit = { ...team().staff[0], maxWeekMinutes: 8 * 60 };
    const on = (week: string, start: string, end: string) => texts([shift(start, end)], { staff: [limit] }, 0, week);
    expect(on("2027-03-22", "2027-03-27T22:00", "2027-03-28T05:00")).toEqual([]);
    expect(on("2027-10-25", "2027-10-30T21:00", "2027-10-31T06:00")).toEqual([
      "Jo has 9 hours this week, over their limit of 8",
    ]);
  });

  it("checks that people have what a shift needs between them", () => {
    const [jo] = team().staff;
    const staff = [{ ...jo, skillIds: ["till"] }, { ...jo, id: "sam", name: "Sam", skillIds: ["keys"] }, { ...jo, id: "lee", name: "Lee", skillIds: [] }];
    const on = (...who: (string | null)[]) =>
      texts(who.map((staffId) => ({ ...shift("2027-01-04T09:00", "2027-01-04T17:00", staffId), skillIds: ["keys", "till"] })), { staff });
    expect(on("jo", "sam")).toEqual([]);
    expect(on("jo")).toEqual(["Nobody on Till and Keys on Monday, 9am to 5pm, has Keys"]);
    expect(on("jo", null)).toEqual(["Till and Keys on Monday, 9am to 5pm, needs someone with Keys"]);
    expect(on("jo", "sam", null)).toEqual(["Till and Keys on Monday, 9am to 5pm, needs someone"]);
    expect(on("jo", "sam", "lee")).toEqual(["Lee doesn’t have Till or Keys, for Monday from 9am to 5pm"]);
  });

  it("groups empty places, and points to the shifts to open", () => {
    const empty = [1, 2].map(() => shift("2027-01-04T09:00", "2027-01-04T17:00", null));
    const [problem] = problems(empty);
    expect(problem).toMatchObject({
      text: "Till on Monday, 9am to 5pm, needs 2 people",
      shiftId: empty[0].id,
    });
  });

  it("leaves out anything that has already finished", () => {
    const shifts = [shift("2027-01-04T09:00", "2027-01-04T17:00", null), shift("2027-01-06T09:00", "2027-01-06T17:00", null)];
    const wednesday = Date.UTC(2027, 0, 6, 8);
    expect(texts(shifts, { hours: every("09:00", "17:00", [1, 3]) }, wednesday)).toEqual([
      "Nobody is working from 9am to 5pm on Wednesday",
      "Till on Wednesday, 9am to 5pm, needs someone",
    ]);
  });
});

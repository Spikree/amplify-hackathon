import { Check, LockKeyhole, X } from "lucide-react";
import Image from "next/image";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { RatingMark } from "@/components/stress/RatingMark";
import { people } from "./friday";

/**
 * Small pictures of the app, drawn with its own shapes and colours. The words beside each one say
 * the same thing, so wherever they are used they are hidden from screen readers.
 * The `play-` classes make each one act out what it means. They're explained in motion.css.
 */

/** When a movement starts, in seconds after its picture starts to play. */
export const at = (seconds: number) => ({ "--at": `${seconds}s` }) as CSSProperties;

const colours = {
  yellow: "bg-shift-yellow",
  blue: "bg-shift-blue text-white",
  green: "bg-shift-green text-white",
  red: "bg-shift-red text-white",
  empty: "hatch",
};

export const Window = ({ className = "", ...props }: ComponentProps<"div">) => (
  <div className={`rounded-2xl bg-background p-4 shadow-window ${className}`} {...props} />
);

const Bar = ({
  colour,
  title,
  hours,
  className = "",
  style,
}: {
  colour: keyof typeof colours;
  title: string;
  hours?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) => (
  <span
    className={`flex h-12 flex-col justify-center rounded-xl px-3 text-sm leading-tight whitespace-nowrap ${colours[colour]} ${className}`}
    style={style}
  >
    <strong className="font-semibold">{title}</strong>
    {hours}
  </span>
);

const Person = ({ name, note, ringing }: { name: string; note?: string; ringing?: boolean }) => (
  <span className="flex items-center gap-3">
    <Image
      src={people.find((person) => person.name === name)!.face}
      alt=""
      sizes="40px"
      className={`size-10 shrink-0 rounded-full object-cover ring-1 ring-foreground/10 ${ringing ? "play-ring" : ""}`}
    />
    <span className="grid leading-tight">
      <strong className="font-semibold">{name}</strong>
      {note && <span className="text-sm text-muted-foreground">{note}</span>}
    </span>
  </span>
);

const FakeButton = ({ pressed, children }: { pressed: number; children: string }) => (
  <span
    className="play-press grid h-11 place-items-center rounded-full bg-primary font-semibold text-primary-foreground"
    style={at(pressed)}
  >
    {children}
  </span>
);

/** A shift's second line: its hours, until someone new takes it over. */
const Handover = ({ hours, was, when }: { hours: string; was: string; when: number }) => (
  <span className="grid *:[grid-area:1/1]" style={at(when)}>
    <span className="play-fade opacity-0 [--low:1]">{hours}</span>
    <span className="play-fade">{was}</span>
  </span>
);

const Count = ({ to }: { to: number }) => (
  <span className="play-count" style={{ "--count": to } as CSSProperties} />
);

/* How it works, one picture for each step. */

export const SayWho = () => (
  <Window className="grid gap-2">
    <Person name="Sam" note="Keys, till" />
    {["One shift", "All day", "The rest of the week"].map((length, index) => (
      <span
        key={length}
        className={`flex h-10 items-center gap-3 rounded-xl border px-3 text-sm ${index ? "" : "play-choose border-foreground"}`}
        style={at(0.6)}
      >
        <span
          className={`size-4 rounded-full border ${index ? "border-input" : "play-choose border-5 border-foreground [--was:var(--color-input)]"}`}
        />
        {length}
      </span>
    ))}
    <FakeButton pressed={1.4}>Sam’s out</FakeButton>
  </Window>
);

/** Sam's shift turns red. Charlie takes Jo's shift, which frees Jo to take Sam's. */
export const Repair = () => (
  <Window className="grid gap-3 *:[--y:-3.75rem]">
    {[
      { name: "Sam", bar: <Bar colour="empty" title="Out today" className="w-1/2 items-center" /> },
      {
        name: "Jo",
        bar: (
          <Bar
            colour="yellow"
            title="Opens up"
            hours={<Handover hours="07:00–13:00" was="was Sam’s" when={2.6} />}
            className="play-rescue w-1/2"
          />
        ),
      },
      {
        name: "Charlie",
        bar: (
          <Bar
            colour="blue"
            title="Till"
            hours={<Handover hours="12:00–18:00" was="was Jo’s" when={1.6} />}
            className="play-slide ml-auto w-1/2"
            style={at(1)}
          />
        ),
      },
    ].map(({ name, bar }) => (
      <div key={name} className="grid grid-cols-[3rem_1fr] items-center sm:grid-cols-[8rem_1fr]">
        <span className="max-sm:[&_strong]:hidden">
          <Person name={name} />
        </span>
        {bar}
      </div>
    ))}
  </Window>
);

export const CallCard = () => (
  <Window className="grid gap-3">
    <Person name="Jo" note="07700 900142" ringing />
    <span className="text-sm leading-snug">
      Open up, 07:00 to 13:00.
      <span className="block text-muted-foreground">Has keys, and has had 15 hours’ rest.</span>
    </span>
    <span className="flex gap-1.5 text-sm font-semibold">
      <span
        className="play-light flex h-9 items-center gap-1.5 rounded-full bg-shift-green px-3 text-white [--was:var(--color-secondary)]"
        style={at(2)}
      >
        <Check className="play-tick size-3.5" strokeWidth={3} /> Said yes
      </span>
      <span className="flex h-9 items-center rounded-full bg-secondary px-3">Said no</span>
    </span>
  </Window>
);

export const SaidYes = () => (
  <Window className="grid gap-4">
    {[
      { name: "Jo", note: "Opens up" },
      { name: "Charlie", note: "Takes the till" },
    ].map((person, index) => (
      <span key={person.name} className="flex items-center justify-between">
        <Person {...person} />
        <span
          className="play-pop grid size-6 shrink-0 place-items-center rounded-full bg-shift-green text-white"
          style={at(0.4 + index * 0.6)}
        >
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      </span>
    ))}
    <span className="play-fade [--low:0.6]" style={at(1.5)}>
      <FakeButton pressed={2.1}>Change the rota</FakeButton>
    </span>
  </Window>
);

/* The rules, one picture each. */

export const RightSkill = () => (
  <Window className="grid gap-4">
    {[
      { name: "Jo", skills: ["Keys", "Till"] },
      { name: "Robin", skills: ["Till"] },
    ].map(({ name, skills }) => (
      <span key={name} className="flex items-center justify-between gap-3">
        <Person name={name} />
        <span className="flex gap-1.5 text-sm font-medium">
          {skills.map((skill) => (
            <span
              key={skill}
              className={`rounded-full px-3 py-1 ${skill === "Keys" ? "play-light bg-shift-yellow" : "bg-muted"}`}
              style={at(0.5)}
            >
              {skill}
            </span>
          ))}
        </span>
      </span>
    ))}
  </Window>
);

export const OnePlace = () => (
  <Window className="relative grid gap-2 overflow-clip">
    <Bar
      colour="blue"
      title="Till"
      hours="09:00–15:00"
      className="play-slide w-3/5 [--x:-2rem]"
      style={at(0.2)}
    />
    <Bar
      colour="green"
      title="Kitchen"
      hours="12:00–18:00"
      className="play-slide ml-auto w-3/5 items-end [--x:2rem]"
      style={at(0.2)}
    />
    <span
      className="play-pop absolute top-1/2 left-1/2 grid size-9 -translate-1/2 place-items-center rounded-full border-3 border-background bg-shift-red text-white"
      style={at(0.7)}
    >
      <X className="size-4" strokeWidth={3} />
    </span>
  </Window>
);

export const Rest = () => (
  <Window className="flex items-center gap-1.5">
    <Bar colour="yellow" title="Closes" hours="to 21:00" className="flex-1" />
    <Bar
      colour="empty"
      title="11 hours"
      className="play-grow min-w-0 flex-[1.3] items-center overflow-hidden"
      style={at(0.4)}
    />
    <Bar colour="yellow" title="Opens" hours="from 08:00" className="flex-1" />
  </Window>
);

export const WeekHours = () => (
  <Window className="grid gap-3" style={at(0.3)}>
    <span className="flex items-center justify-between">
      <Person name="Alex" />
      <span className="text-sm text-muted-foreground tabular-nums">
        <Count to={34} /> of 40 hours
      </span>
    </span>
    <span className="flex h-3 overflow-hidden rounded-full bg-muted">
      <span className="play-slide w-[85%] rounded-full bg-shift-green [--x:-100%]" />
    </span>
  </Window>
);

export const TimeAway = () => (
  <Window className="grid gap-3">
    <Person name="Charlie" note="Away Thursday to Saturday" />
    <span className="grid grid-cols-7 gap-1 text-center text-sm font-semibold">
      {[..."MTWTFSS"].map((day, index) => (
        <span
          key={index}
          className={`rounded-lg py-2 ${index > 2 && index < 6 ? "play-hatch hatch" : "bg-muted"}`}
          style={at(index * 0.25 - 0.35)}
        >
          {day}
        </span>
      ))}
    </span>
  </Window>
);

export const Started = () => (
  <Window className="relative">
    <span className="flex h-12 items-center justify-between rounded-xl bg-shift-green px-3 text-sm leading-tight text-white">
      <span className="grid">
        <strong className="font-semibold">Kitchen</strong>
        07:30–14:00
      </span>
      <LockKeyhole className="play-pop size-4" style={at(1.4)} />
    </span>
    <span className="play-sweep absolute inset-y-1.5 left-[45%] w-0.5 bg-shift-red" style={at(0.3)} />
    <span
      className="play-sweep absolute -top-3 left-[45%] -translate-x-1/2 rounded-full bg-shift-red px-2.5 py-1 text-xs font-semibold text-white"
      style={at(0.3)}
    >
      Now
    </span>
  </Window>
);

/** What it finds on the demo's own rota. tests/demo.test.ts checks the numbers. */
export const WeakSpots = () => (
  <Window className="grid gap-4 p-5 sm:p-6">
    <strong className="text-heading tabular-nums">
      <Count to={15} /> weak spots
    </strong>
    {[
      { rating: "breaks", text: "Keys on Tuesday, 7am to 2pm, has no backup", who: "If Sam’s out" },
      { rating: "breaks", text: "Keys on Tuesday, 2pm to 9pm, has no backup", who: "If Priya’s out" },
      { rating: "fragile", text: "Keys on Friday, 7am to 2pm, takes 2 calls to cover", who: "If Priya’s out" },
    ].map(({ rating, text, who }, index) => (
      <span key={text} className="flex gap-3 leading-snug">
        <span className="play-pop size-6 shrink-0" style={at(0.4 + index * 0.35)}>
          <RatingMark rating={rating as "breaks" | "fragile"} />
        </span>
        <span>
          <strong className="block font-semibold">{text}</strong>
          <span className="text-sm text-muted-foreground">{who}</span>
        </span>
      </span>
    ))}
    <span
      className="play-fade rounded-xl bg-muted px-4 py-3 leading-snug"
      style={at(1.6)}
    >
      <strong className="block font-semibold">One more person with Keys</strong>
      <span className="text-sm text-muted-foreground">Clears 9 of 15 weak spots</span>
    </span>
  </Window>
);

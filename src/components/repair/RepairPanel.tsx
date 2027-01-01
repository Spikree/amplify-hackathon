import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { Names } from "@/components/team/ShowMore";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  askedAbout,
  chosenRepair,
  givenUpIn,
  optionsFor,
  readyToApply,
  type Arranging,
  type Call,
  type GivenUp,
} from "@/repair/calls";
import type { Reply } from "@/repair/saved";
import {
  askFor,
  count,
  giveUpWords,
  limitWords,
  swapWords,
  together,
  whyNobody,
  whyThem,
  type Voice,
} from "@/repair/words";
import { list } from "@/rota/week";
import type { Id, Repair } from "@/solver/types";

/** What a manager can do here. */
export type Act = (
  action:
    | { type: "reply"; staffId: Id; reply: Reply }
    | { type: "choose"; index: number }
    | { type: "drop_promises" | "apply" },
) => void;

/** How to reach someone, whether they've said it's OK to ask, and whether they're out for another shift. */
export type Contact = { phone: string | null; email: string | null; canAsk: boolean; isOut?: boolean };

/** Who to call, and what to do with each answer. It's the same for the demo and a real rota. */
export function RepairPanel({
  arranging,
  calls,
  voice,
  contactOf,
  comesOff,
  act,
  busy = false,
}: {
  arranging: Arranging;
  calls: Call[];
  voice: Voice;
  contactOf: (staffId: Id) => Contact;
  /** Who would come off a shift if it's left open. It's nobody if they're out, or it was empty already. */
  comesOff: (shiftId: Id) => Id | null | undefined;
  act: Act;
  /** The rota is being changed right now. */
  busy?: boolean;
}) {
  const { plan, chosen } = arranging;
  /** The repair that's waiting for a yes to emptying someone's own shift. */
  const [checking, setChecking] = useState<Repair>();
  const repair = chosenRepair(arranging);
  if (!plan || !repair) return <p className="font-semibold">Working out a repair…</p>;

  const { provenBest, blockers } = plan.result;
  const options = optionsFor(arranging);
  /** The best one is in both lists, so there's always a way back to it. */
  const ways = options.filter(({ index, isSwap, isDirect }) => index === 0 || (!isSwap && !isDirect));
  const swaps = options.filter(({ index, isSwap }) => index === 0 || isSwap);
  /** For when it's easier to ask fewer people, even if it goes past a limit. */
  const directs = options.filter(({ index, isDirect }) => index === 0 || isDirect);
  const isDirect = options.some((option) => option.index === chosen && option.isDirect);
  const isSwap = options.some((option) => option.index === chosen && option.isSwap);
  /** How many more there are in a list than what's chosen now, or the best one. */
  const more = (list: typeof options) => {
    const current = list.some(({ index }) => index === chosen) ? chosen : 0;
    return list.filter(({ index }) => index !== current).length;
  };
  /** Who is swapping, and how good this repair is. */
  const about = [
    isSwap && swapWords(voice, repair).title,
    chosen > 0
      ? isDirect
        ? "Everyone keeps their own shifts."
        : !isSwap && "Another way to do it."
      : provenBest
        ? "The least disruptive repair there is."
        : arranging.refining
          ? "The best found so far. Still checking for a better one."
          : "The best found so far. There may be a better one.",
  ];
  const waiting = calls.filter(({ toAsk }) => toAsk.length).length;
  const ready = readyToApply(arranging) && !busy;
  const open = repair.uncoveredShiftIds;
  /** Shifts that nobody can cover for the same reasons are only explained once. */
  const gaps = together(
    voice,
    open.map((shiftId) => ({ shiftId, reasons: whyNobody(voice, blockers, shiftId) })),
    ({ shiftId }) => shiftId,
    ({ reasons }) => JSON.stringify(reasons),
  );
  const givenUp = givenUpIn(repair, comesOff);
  const giveUp = giveUpWords(voice, givenUp, repair.changes);
  const people = repair.score.peopleChanged;
  const nothing = people === 0 && open.length === 0;
  const namesIn = ({ changes }: Repair) =>
    list([...new Set(changes.map(({ to }) => voice.nameOf(to)))]) || "Leave it open";
  /** What choosing it would cost, so it's clear before it's chosen. */
  const emptiedBy = (other: Repair) =>
    list(voice.shiftNames(givenUpIn(other, comesOff).map(({ shiftId }) => shiftId)));
  const leavesEmpty = (other: Repair) =>
    emptiedBy(other) && <span className="block text-sm text-destructive">Leaves {emptiedBy(other)} empty</span>;
  /** Each limit it goes past. With more than one person, it says whose. */
  const pastLimits = ({ changes, reasons }: Repair) => {
    const people = [...new Set(changes.map(({ to }) => to))];
    return people.flatMap((id) =>
      limitWords(voice, reasons, id).map((line) => (people.length > 1 ? `${voice.nameOf(id)}: ${line}` : line)),
    );
  };
  const choose = (index: number) => act({ type: "choose", index });
  /** Whoever is out, and so would be the one to work a shift in return. */
  const returning = [...new Set(swaps.flatMap(({ repair }) => swapWords(voice, repair).returning))];

  return (
    // Only fades if a new repair takes long enough to notice.
    <div
      aria-busy={arranging.planning}
      className={`flex flex-col gap-6 transition-opacity ${arranging.planning ? "opacity-50 delay-200" : ""}`}
    >
      <div>
        <h2 id="repair-title" className="text-heading">
          {nothing
            ? "Nothing left to cover"
            : people === 0
              ? "Nobody can cover this"
              : open.length > 0
                ? "This covers part of it"
                : `Fixed if ${people === 1 ? "1 person says" : `${people} people say`} yes`}
        </h2>
        {people > 0 && <p className="pt-1 text-muted-foreground">{about.filter(Boolean).join(" ")}</p>}
      </div>

      {plan.withoutPromises && (
        <div className="rounded-2xl bg-shift-yellow/25 p-4">
          <p>
            Keeping what people already agreed leaves{" "}
            {count(plan.result.best.score.uncovered, "shift")} open. Starting again would leave{" "}
            {plan.withoutPromises.best.score.uncovered || "none"}, but you’d need to let{" "}
            {list([...new Set(arranging.agreed.map(({ to }) => voice.nameOf(to)))])} know.
          </p>
          <Button variant="secondary" className="mt-3" onClick={() => act({ type: "drop_promises" })}>
            Start again
          </Button>
        </div>
      )}

      {more(directs) > 0 && (
        <fieldset>
          <legend className="font-semibold">Choose how to fix it</legend>
          <div className="grid gap-2 pt-2">
            {directs.map(({ repair: other, index }) => (
              <Choice key={index} name="direct" checked={chosen === index} onChoose={() => choose(index)}>
                {index > 0
                  ? `Just ask ${namesIn(other)}`
                  : other.score.peopleChanged
                    ? `Ask ${count(other.score.peopleChanged, "person", "people")}`
                    : "Leave it open"}
                {(index > 0 ? pastLimits(other) : other.score.peopleChanged ? ["Keeps to every limit."] : []).map((line) => (
                  <span key={line} className="block text-sm text-muted-foreground">
                    {line}
                  </span>
                ))}
                {index > 0 && !other.changes.every(({ to }) => contactOf(to).canAsk) && (
                  <span className="block text-sm font-medium">Hasn’t said it’s OK to ask.</span>
                )}
                {other.uncoveredShiftIds.length > 0 && other.score.peopleChanged > 0 && (
                  <span className="block text-sm text-destructive">
                    Leaves {list(voice.shiftNames(other.uncoveredShiftIds))} empty
                  </span>
                )}
              </Choice>
            ))}
          </div>
        </fieldset>
      )}

      {gaps.map((same) => (
        <div key={same[0].shiftId}>
          <h3 className="font-semibold wrap-anywhere">
            Still open: {list(voice.shiftNames(same.map(({ shiftId }) => shiftId)))}
          </h3>
          <ul className="mt-2 rounded-2xl bg-background px-4 py-1 leading-snug wrap-anywhere empty:hidden">
            {same[0].reasons.map(({ why, names }) => (
              <li key={why} className="border-b py-2.5 last:border-b-0">
                <strong className="font-semibold">{why}</strong>
                {names.length > 0 && ": "}
                <Names names={names} title={why} count={count(names.length, "person", "people")} />
              </li>
            ))}
          </ul>
        </div>
      ))}

      {calls.length > 0 && (
        <div>
          <h3 className="font-semibold">Who to call</h3>
          {chosen <= plan.result.alternatives.length && !calls.every(({ staffId }) => contactOf(staffId).canAsk) && (
            <p className="pt-1 leading-snug text-muted-foreground">
              We only suggest people who haven’t said it’s OK to ask when nobody else can cover.
            </p>
          )}
          <ul className="grid gap-2 pt-2">
            {calls.map((call) => (
              <CallCard
                key={call.staffId}
                call={call}
                repair={repair}
                givenUp={givenUp}
                voice={voice}
                contact={contactOf(call.staffId)}
                onReply={(reply) => act({ type: "reply", staffId: call.staffId, reply })}
              />
            ))}
          </ul>
        </div>
      )}

      <div>
        <Button
          size="lg"
          className="w-full"
          aria-disabled={!ready}
          aria-describedby="apply-note"
          onClick={() => ready && (givenUp.length ? setChecking(repair) : act({ type: "apply" }))}
        >
          {busy ? "Changing the rota…" : nothing ? "Done" : people === 0 ? "Leave it open" : "Change the rota"}
        </Button>
        <p id="apply-note" className="pt-3 text-center text-sm text-balance text-muted-foreground">
          {waiting > 0
            ? `Nothing changes until everyone says yes. ${count(waiting, "person", "people")} to go.`
            : people > 0
              ? "Everyone has said yes."
              : nothing
                ? "The rota stays as it is."
                : "The rota will show the gap."}
        </p>
      </div>

      {more(swaps) > 0 && (
        <details className="border-t pt-4">
          <summary className="cursor-pointer rounded-lg py-1 font-semibold">
            Swap shifts with someone{options[0].index === 0 && options[0].isSwap && " else"} ({more(swaps)})
            <span className="block pl-4 text-sm leading-snug font-normal text-muted-foreground">
              {returning.length > 1 ? "Whoever is out" : returning[0]} works one of theirs in return.
            </span>
          </summary>
          <fieldset>
            <legend className="sr-only">Choose a swap</legend>
            <div className="grid gap-2 pt-3">
              {swaps.map((swap) => {
                const { repair, index } = swap;
                if (!swap.isSwap)
                  return (
                    <Choice key={index} name="swap" checked={!isSwap} onChoose={() => choose(index)}>
                      No swap
                    </Choice>
                  );
                const { name, lines, askedIds } = swapWords(voice, repair);
                return (
                  <Choice key={index} name="swap" checked={chosen === index} onChoose={() => choose(index)}>
                    {name}
                    {index === 0 && <strong className="font-semibold"> (best)</strong>}
                    {lines.map((line) => (
                      <span key={line} className="block text-sm text-muted-foreground">
                        {line}
                      </span>
                    ))}
                    {!askedIds.every((staffId) => contactOf(staffId).canAsk) && (
                      <span className="block text-sm font-medium">Hasn’t said it’s OK to ask.</span>
                    )}
                    {leavesEmpty(repair)}
                  </Choice>
                );
              })}
            </div>
          </fieldset>
        </details>
      )}

      {more(ways) > 0 && (
        <details className="border-t pt-4">
          <summary className="cursor-pointer rounded-lg py-1 font-semibold">
            Other ways to fix it ({more(ways)})
          </summary>
          <fieldset>
            <legend className="sr-only">Choose a repair</legend>
            <div className="grid gap-2 pt-3">
              {ways.map(({ repair, index }) => (
                <Choice key={index} name="option" checked={chosen === index} onChoose={() => choose(index)}>
                  {namesIn(repair)}
                  {index === 0 && <strong className="font-semibold"> (best)</strong>}
                  {leavesEmpty(repair)}
                </Choice>
              ))}
            </div>
          </fieldset>
        </details>
      )}

      {/* If the repair changes while this is open, it's a different question. */}
      <AlertDialog open={checking === repair && ready} onOpenChange={() => setChecking(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="wrap-anywhere">{giveUp.title}</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">{giveUp.lines.join(" ")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                setChecking(undefined);
                act({ type: "apply" });
              }}
            >
              Yes, leave it empty
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** One of several ways to go. */
function Choice({
  name,
  checked,
  onChoose,
  children,
}: {
  name: string;
  checked: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-transparent bg-background px-4 py-2 leading-tight transition-colors hover:border-foreground has-checked:border-foreground">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChoose}
        className="size-5 shrink-0 accent-foreground"
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </label>
  );
}

const replies: { reply: Reply; label: string }[] = [
  { reply: "yes", label: "Said yes" },
  { reply: "no", label: "Said no" },
  { reply: "no_answer", label: "No answer" },
];

function CallCard({
  call,
  repair,
  givenUp,
  voice,
  contact: { phone, email, canAsk, isOut },
  onReply,
}: {
  call: Call;
  repair: Repair;
  givenUp: GivenUp[];
  voice: Voice;
  contact: Contact;
  onReply: (reply: Reply) => void;
}) {
  const { staffId, toAsk, saidYes, tryAgain } = call;
  const name = voice.nameOf(staffId);
  const agreed = !toAsk.length;
  const earlier = agreed ? [] : saidYes;
  const asked = askedAbout(call).filter((change) => !earlier.includes(change));
  const link = "min-w-0 rounded py-1 font-medium wrap-anywhere underline underline-offset-4 hover:decoration-2";
  return (
    <li className="rounded-2xl bg-background p-4">
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <strong className="min-w-0 text-lg font-semibold wrap-anywhere">{name}</strong>
        {phone ? (
          <a href={`tel:${phone.replaceAll(" ", "")}`} aria-label={`Call ${name}, ${phone}`} className={link}>
            {phone}
          </a>
        ) : email ? (
          <a href={`mailto:${email}`} aria-label={`Email ${name}, ${email}`} className={link}>
            {email}
          </a>
        ) : (
          <span className="py-1 text-muted-foreground">No number or email saved</span>
        )}
      </p>
      {tryAgain && <p className="font-medium">Didn’t answer before. Worth another try.</p>}
      {!canAsk && <p className="pb-1 leading-snug font-medium">Hasn’t said it’s OK to ask.</p>}
      {isOut && <p className="pb-1 leading-snug font-medium">Out for another shift, so only ask if they’re up to it.</p>}
      {earlier.length > 0 && (
        <p className="flex gap-2 pb-1 leading-snug">
          <Check className="mt-0.5 size-4 shrink-0 text-shift-green" strokeWidth={3} aria-hidden="true" />
          <span className="min-w-0 wrap-anywhere">
            Already said yes to {list(voice.shiftNames(earlier.map(({ shiftId }) => shiftId)))}.
          </span>
        </p>
      )}
      {askFor(voice, asked, repair.changes, staffId, givenUp).map((line) => (
        <p key={line} className="leading-snug wrap-anywhere">
          {line}
        </p>
      ))}
      {limitWords(voice, repair.reasons, staffId).map((line) => (
        <p key={line} className="leading-snug font-medium wrap-anywhere">
          {line}
        </p>
      ))}
      <p className="pt-1 text-sm leading-snug wrap-anywhere text-muted-foreground">
        {whyThem(voice, repair.reasons, staffId)}
      </p>
      <div role="group" aria-label={`What ${name} said`} className="grid grid-cols-3 gap-1.5 pt-4">
        {replies.map(({ reply, label }) => {
          const pressed = agreed && reply === "yes";
          return (
            <button
              key={reply}
              type="button"
              aria-pressed={pressed}
              onClick={() => !pressed && onReply(reply)}
              className="h-11 cursor-pointer rounded-full bg-secondary px-1 text-sm font-semibold whitespace-nowrap transition-colors hover:bg-foreground/15 aria-pressed:bg-shift-green aria-pressed:text-white"
            >
              {pressed && <span aria-hidden="true">✓ </span>}
              {label}
            </button>
          );
        })}
      </div>
    </li>
  );
}

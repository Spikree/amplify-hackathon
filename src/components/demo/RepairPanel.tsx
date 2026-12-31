import { Button } from "@/components/ui/button";
import {
  callList,
  chosenRepair,
  optionsFor,
  personById,
  readyToApply,
  type Call,
  type Incident,
  type Reply,
} from "@/demo/session";
import { askFor, count, list, shiftName, whyNobody, whyThem } from "@/demo/words";
import type { Repair } from "@/solver/types";

type Act = (
  action:
    | { type: "reply"; staffId: string; reply: Reply }
    | { type: "choose"; index: number }
    | { type: "drop_promises" | "apply" },
) => void;

const names = (repair: Repair) =>
  list([...new Set(repair.changes.map(({ to }) => personById(to).name))]) || "Leave it open";

export function RepairPanel({ incident, act }: { incident: Incident; act: Act }) {
  const { plan, chosen } = incident;
  const repair = chosenRepair(incident);
  if (!plan || !repair) return <p className="font-semibold">Working out a repair…</p>;

  const { provenBest, blockers } = plan.result;
  const options = optionsFor(incident);
  const calls = callList(incident);
  const waiting = calls.filter(({ reply }) => reply !== "yes").length;
  const ready = readyToApply(incident);
  const open = repair.uncoveredShiftIds;
  const people = repair.score.peopleChanged;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 id="repair-title" className="text-heading">
          {people === 0
            ? "Nobody can cover this"
            : open.length > 0
              ? "This covers part of it"
              : `Fixed if ${people === 1 ? "1 person says" : `${people} people say`} yes`}
        </h2>
        {people > 0 && (
          <p className="pt-1 text-muted-foreground">
            {chosen > 0
              ? "Another way to do it."
              : provenBest
                ? "The least disruptive repair there is."
                : incident.refining
                  ? "The best found so far. Still checking for a better one."
                  : "The best found so far. There may be a better one."}
          </p>
        )}
      </div>

      {plan.withoutPromises && (
        <div className="rounded-2xl bg-shift-yellow/25 p-4">
          <p>
            Keeping what people already agreed leaves{" "}
            {count(plan.result.best.score.uncovered, "shift")} open. Starting again would leave{" "}
            {plan.withoutPromises.best.score.uncovered || "none"}, but you’d need to let{" "}
            {list([...new Set(incident.agreed.map(({ to }) => personById(to).name))])} know.
          </p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => act({ type: "drop_promises" })}
          >
            Start again
          </Button>
        </div>
      )}

      {open.map((shiftId) => (
        <div key={shiftId}>
          <h3 className="font-semibold">Still open: {shiftName(shiftId)}</h3>
          <ul className="mt-2 rounded-2xl bg-background px-4 py-1 leading-snug">
            {whyNobody(blockers, shiftId).map(({ why, who }) => (
              <li key={why} className="border-b py-2.5 last:border-b-0">
                <strong className="font-semibold">{why}</strong>
                {who && `: ${who}`}
              </li>
            ))}
          </ul>
        </div>
      ))}

      {calls.length > 0 && (
        <div>
          <h3 className="font-semibold">Who to call</h3>
          <ul className="grid gap-2 pt-2">
            {calls.map((call) => (
              <CallCard key={call.staffId} call={call} repair={repair} act={act} />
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
          onClick={() => ready && act({ type: "apply" })}
        >
          {people === 0 ? "Leave it open" : "Change the rota"}
        </Button>
        <p id="apply-note" className="pt-3 text-center text-sm text-balance text-muted-foreground">
          {waiting > 0
            ? `Nothing changes until everyone says yes. ${count(waiting, "person", "people")} to go.`
            : people > 0
              ? "Everyone has said yes."
              : "The rota will show the gap."}
        </p>
      </div>

      {options.length > 1 && (
        <details className="border-t pt-4">
          <summary className="cursor-pointer rounded-lg py-1 font-semibold">
            Other ways to fix it ({options.length - 1})
          </summary>
          <fieldset>
            <legend className="sr-only">Choose a repair</legend>
            <div className="grid gap-2 pt-3">
              {options.map((option, index) => (
                <label
                  key={option.changes.map(({ shiftId, to }) => shiftId + to).join()}
                  className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-transparent bg-background px-4 py-2 leading-tight transition-colors hover:border-foreground has-checked:border-foreground"
                >
                  <input
                    type="radio"
                    name="option"
                    checked={chosen === index}
                    onChange={() => act({ type: "choose", index })}
                    className="size-5 shrink-0 accent-foreground"
                  />
                  <span>
                    {names(option)}
                    {index === 0 && <strong className="font-semibold"> (best)</strong>}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </details>
      )}
    </div>
  );
}

function CallCard({
  call: { staffId, changes, reply, tryAgain },
  repair,
  act,
}: {
  call: Call;
  repair: Repair;
  act: Act;
}) {
  const { name, phone } = personById(staffId);
  const replies: { reply: Reply; label: string }[] = [
    { reply: "yes", label: "Said yes" },
    { reply: "no", label: "Said no" },
    { reply: "no_answer", label: "No answer" },
  ];
  return (
    <li className="rounded-2xl bg-background p-4">
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <strong className="text-lg font-semibold">{name}</strong>
        <a
          href={`tel:${phone.replaceAll(" ", "")}`}
          aria-label={`Call ${name}, ${phone}`}
          className="rounded py-1 font-medium underline underline-offset-4 hover:decoration-2"
        >
          {phone}
        </a>
      </p>
      {tryAgain && <p className="font-medium">Didn’t answer before. Worth another try.</p>}
      {askFor(changes, repair.changes, staffId).map((line) => (
        <p key={line} className="leading-snug">
          {line}
        </p>
      ))}
      <p className="pt-1 text-sm leading-snug text-muted-foreground">
        {whyThem(repair.reasons, staffId)}
      </p>
      <div role="group" aria-label={`What ${name} said`} className="grid grid-cols-3 gap-1.5 pt-4">
        {replies.map(({ reply: value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={reply === value}
            onClick={() => reply !== value && act({ type: "reply", staffId, reply: value })}
            className="h-11 cursor-pointer rounded-full bg-secondary px-1 text-sm font-semibold whitespace-nowrap transition-colors hover:bg-foreground/15 aria-pressed:bg-shift-green aria-pressed:text-white"
          >
            {reply === value && <span aria-hidden="true">✓ </span>}
            {label}
          </button>
        ))}
      </div>
    </li>
  );
}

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
  if (!plan || !repair) return <p className="font-bold">Working out a repair…</p>;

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
        <h2 id="repair-title" className="font-display text-2xl leading-tight">
          {people === 0
            ? "Nobody can cover this"
            : open.length > 0
              ? "This covers part of it"
              : `Fixed if ${people === 1 ? "1 person says" : `${people} people say`} yes`}
        </h2>
        {people > 0 && (
          <p className="pt-1">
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
        <div className="rounded-lg border-l-4 border-board-yellow bg-white p-4">
          <p>
            Keeping what people already agreed leaves{" "}
            {count(plan.result.best.score.uncovered, "shift")} open. Starting again would leave{" "}
            {plan.withoutPromises.best.score.uncovered || "none"}, but you’d need to let{" "}
            {list([...new Set(incident.agreed.map(({ to }) => personById(to).name))])} know.
          </p>
          <button type="button" onClick={() => act({ type: "drop_promises" })} className={quiet}>
            Start again
          </button>
        </div>
      )}

      {open.map((shiftId) => (
        <div key={shiftId}>
          <h3 className="font-bold">Still open: {shiftName(shiftId)}</h3>
          <ul className="pt-1 text-base leading-snug">
            {whyNobody(blockers, shiftId).map(({ why, who }) => (
              <li key={why} className="border-t border-apron/15 py-1.5">
                <strong>{why}</strong>
                {who && `: ${who}`}
              </li>
            ))}
          </ul>
        </div>
      ))}

      {calls.length > 0 && (
        <div>
          <h3 className="font-bold">Who to call</h3>
          <ul>
            {calls.map((call) => (
              <CallCard key={call.staffId} call={call} repair={repair} act={act} />
            ))}
          </ul>
        </div>
      )}

      <div>
        <button
          type="button"
          aria-disabled={!ready}
          aria-describedby="apply-note"
          onClick={() => ready && act({ type: "apply" })}
          className="min-h-14 w-full cursor-pointer rounded-lg bg-apron px-6 text-lg font-bold text-white transition-colors hover:bg-apron-lift aria-disabled:cursor-not-allowed aria-disabled:bg-apron-soft"
        >
          {people === 0 ? "Leave it open" : "Change the rota"}
        </button>
        <p id="apply-note" className="pt-2 text-base text-apron-soft">
          {waiting > 0
            ? `Nothing changes until everyone says yes. ${count(waiting, "person", "people")} to go.`
            : people > 0
              ? "Everyone has said yes."
              : "The rota will show the gap."}
        </p>
      </div>

      {options.length > 1 && (
        <details className="border-t border-apron/20 pt-3">
          <summary className="min-h-8 cursor-pointer font-bold">
            Other ways to fix it ({options.length - 1})
          </summary>
          <fieldset>
          <legend className="sr-only">Choose a repair</legend>
          <div className="grid gap-2 pt-2">
            {options.map((option, index) => (
              <label
                key={option.changes.map(({ shiftId, to }) => shiftId + to).join()}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border-2 border-apron/25 bg-white px-3 py-1.5 leading-tight has-checked:border-apron hover:border-apron"
              >
                <input
                  type="radio"
                  name="option"
                  checked={chosen === index}
                  onChange={() => act({ type: "choose", index })}
                  className="size-5 shrink-0 accent-apron"
                />
                <span>
                  {names(option)}
                  {index === 0 && <strong> (best)</strong>}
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

const quiet =
  "mt-2 min-h-11 cursor-pointer rounded-lg border-2 border-apron px-4 text-base font-bold hover:bg-counter";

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
    <li className="border-t border-apron/15 py-4 first:border-t-0">
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <strong className="text-xl">{name}</strong>
        <a
          href={`tel:${phone.replaceAll(" ", "")}`}
          aria-label={`Call ${name}, ${phone}`}
          className="py-1 font-bold underline underline-offset-4 hover:decoration-2"
        >
          {phone}
        </a>
      </p>
      {tryAgain && <p className="font-semibold">Didn’t answer before. Worth another try.</p>}
      {askFor(changes, repair.changes, staffId).map((line) => (
        <p key={line} className="leading-snug">
          {line}
        </p>
      ))}
      <p className="pt-1 text-base leading-snug text-apron-soft">
        {whyThem(repair.reasons, staffId)}
      </p>
      <div role="group" aria-label={`What ${name} said`} className="grid grid-cols-3 gap-2 pt-3">
        {replies.map(({ reply: value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={reply === value}
            onClick={() => reply !== value && act({ type: "reply", staffId, reply: value })}
            className="min-h-11 cursor-pointer rounded-lg border-2 border-apron px-1 text-base font-bold hover:bg-counter aria-pressed:border-board-green aria-pressed:bg-board-green aria-pressed:text-white"
          >
            {reply === value && <span aria-hidden="true">✓ </span>}
            {label}
          </button>
        ))}
      </div>
    </li>
  );
}

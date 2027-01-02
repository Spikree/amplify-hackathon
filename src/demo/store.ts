import type { Actions } from "@/components/app/App";
import { Refusal } from "@/rota/checks";
import type { Cafe } from "./cafe";
import { freshCafe } from "./freshCafe";
import * as read from "./read";
import * as repairs from "./repairs";
import * as rota from "./rota";
import * as team from "./team";

/**
 * Keeps the demo's cafe in the visitor's browser. Everyone gets their own copy, it's still there
 * when they come back, and nothing is ever sent to a server.
 */

// ---------- Keeping it ----------

const KEY = "covered demo";
/** Goes up when older copies can't be used any more. Anyone who has one starts again. */
const SHAPE = 1;
/** Only used if the browser won't keep anything. Then it lasts until the page is closed. */
let unkept: Cafe | undefined;

function keep(cafe: Cafe) {
  unkept = undefined;
  try {
    localStorage.setItem(KEY, JSON.stringify({ shape: SHAPE, cafe }));
  } catch {
    unkept = cafe;
  }
  return cafe;
}

function load(): Cafe {
  if (unkept) return unkept;
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (kept.shape === SHAPE) return kept.cafe;
  } catch {
    // Storage is off, or what's in it was cut short.
  }
  return keep(freshCafe(Date.now()));
}

/** How far the visitor's clock is ahead of the cafe's, so no time passes while the demo is closed. */
let ahead: number | undefined;
function timeAt(cafe: Cafe) {
  ahead ??= Date.now() - cafe.at;
  return Math.max(cafe.at, Date.now() - ahead);
}

// ---------- Showing it ----------

/** What the pages show. It only changes when something happens, like the real app's do. */
type Seen = { cafe: Cafe; now: number };
let latest: Seen | undefined;
export function look(): Seen {
  if (!latest) {
    const cafe = load();
    latest = { cafe, now: timeAt(cafe) };
  }
  return latest;
}
/** What time it is at the cafe. */
export const now = () => timeAt(look().cafe);

const listeners = new Set<() => void>();
/** Shows the cafe as it is now. */
export function refresh() {
  latest = undefined;
  for (const listener of listeners) listener();
}

/** Every tab shows the same cafe, so one that's changed tells the others. */
export function subscribe(listener: () => void) {
  const onStorage = ({ key }: StorageEvent) => {
    if (key !== null && key !== KEY) return;
    unkept = ahead = undefined;
    refresh();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

// ---------- Changing it ----------

/** Turns a change to the cafe into something the pages can call like one of the app's server actions. */
const action =
  <Input extends unknown[], Result extends object | void>(
    change: (cafe: Cafe, now: number, ...input: Input) => Result,
  ) =>
  async (
    ...input: Input
  ): Promise<({ ok: true } & (Result extends object ? Result : unknown)) | { ok: false; message: string }> => {
    // A copy, so a change that's refused halfway leaves nothing behind.
    const cafe = structuredClone(load());
    const at = timeAt(cafe);
    try {
      const result = change(cafe, at, ...input) as Result extends object ? Result : undefined;
      keep({ ...cafe, at });
      refresh();
      return { ok: true, ...result };
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return { ok: false, message: error.message };
    }
  };

export const actions: Actions = {
  saveTeam: action(team.saveTeam),
  addSkill: action(team.addSkill),
  renameSkill: action(team.renameSkill),
  removeSkill: action(team.removeSkill),
  savePerson: action(team.savePerson),
  removePerson: action(team.removePerson),
  makeStaffLink: action(team.makeStaffLink),
  turnOffStaffLink: action(team.turnOffStaffLink),
  createInvite: action(team.createInvite),
  cancelInvite: action(team.cancelInvite),
  removeManager: action(team.removeManager),
  changeShifts: action(rota.changeShifts),
  copyLastWeek: action(rota.copyLastWeek),
  saveOpeningHours: action(rota.saveOpeningHours),
  addTimeAway: action(rota.addTimeAway),
  removeTimeAway: action(rota.removeTimeAway),
  markOut: action(repairs.markOut),
  cancelOut: action(repairs.cancelOut),
  wantCover: action(repairs.wantCover),
  stopLooking: action(repairs.stopLooking),
  saveAnswer: action(repairs.saveAnswer),
  takeBack: action(repairs.takeBack),
  startAgain: action(repairs.startAgain),
  applyRepair: action(repairs.applyRepair),
};

/** What someone sees with their staff link, which only works in this browser. */
export const getMyShifts = async (token: string) => read.getMyShifts(look().cafe, now(), token);

/** Puts a tip away until the demo is reset. */
export const closeTip = action(({ closedTips }, _now, tip: string) => void closedTips.push(tip));

/** Starts again with a new cafe. */
export function reset() {
  ahead = undefined;
  keep(freshCafe(Date.now()));
  refresh();
}

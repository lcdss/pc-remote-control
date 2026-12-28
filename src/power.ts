import { isHTTPError } from "ky";
import { createSignal } from "solid-js";
import { executeSystemAction } from "./api";
import type { IconName } from "./icons";
import type { SystemAction, SystemSchedule } from "./types";

interface PowerAction {
  label: string;
  icon: IconName;
  /** What the phone says once the PC went down. */
  off: string;
  progress: string;
}

export const POWER: Record<SystemAction, PowerAction> = {
  poweroff: { label: "Power off", icon: "power-settings-new", off: "The PC is off", progress: "Powering off" },
  reboot: { label: "Reboot", icon: "restart-alt", off: "The PC is rebooting", progress: "Rebooting" },
  suspend: { label: "Suspend", icon: "bedtime", off: "The PC is suspended", progress: "Suspending" },
};

export const POWER_ACTIONS: SystemAction[] = ["poweroff", "reboot", "suspend"];

/** A PC going down still sends a few updates first. */
const MINIMUM_DOWNTIME = 20_000;
/** The clocks of the PC and this device can differ a little. */
const CLOCK_MARGIN = 5_000;

/** The action that just took the PC down, sent from this device. */
const [sentDown, setSentDown] = createSignal<{ action: SystemAction; at: number } | null>(null);
let lastSchedule: SystemSchedule | null = null;

export { sentDown };

export async function runNow(action: SystemAction) {
  setSentDown({ action, at: Date.now() });

  try {
    await executeSystemAction({ action, delay: 0 });
  } catch (err) {
    // No answer is what a PC going down looks like
    if (isHTTPError(err)) {
      setSentDown(null);
      throw err;
    }
  }
}

export function noticeSignOfLife() {
  const down = sentDown();

  if (down && Date.now() - down.at > MINIMUM_DOWNTIME) {
    setSentDown(null);
  }
}

export function scheduledTime({ date }: SystemSchedule) {
  return date === undefined ? null : new Date(date).getTime();
}

function isDue(schedule: SystemSchedule) {
  const time = scheduledTime(schedule);

  return time !== null && time <= Date.now() + CLOCK_MARGIN;
}

/** Keeps a due action after the PC drops it from the list on its way down. */
export function rememberSchedule(schedule: SystemSchedule | undefined) {
  if (schedule) {
    lastSchedule = schedule;
  } else if (lastSchedule && !isDue(lastSchedule)) {
    lastSchedule = null;
  }
}

/** Why the connection was probably lost. */
export function dueAction() {
  return lastSchedule && isDue(lastSchedule) ? lastSchedule.action : null;
}

export function forgetSchedule() {
  lastSchedule = null;
}

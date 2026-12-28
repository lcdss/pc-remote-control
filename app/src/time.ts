import { cleanup, signal } from "nsh";
import { playersReadAt } from "./remote";
import type { Player } from "./types";

/** The current time, updated every second. */
export function createNow() {
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), 1_000);
  cleanup(() => clearInterval(timer));

  return now;
}

/** The player's position in seconds. The PC only reports it now and then, so time fills the gap. */
export function createPosition(player: () => Player | undefined) {
  const now = createNow();

  return () => {
    const { status, position = 0, playbackRate = 1, length = 0 } = player() ?? {};
    const elapsed = Math.max(0, now() - playersReadAt()) / 1_000;
    const expected = status === "playing" ? position + elapsed * playbackRate : position;

    return Math.floor(Math.min(expected, length));
  };
}

export function secondsToTime(seconds: number) {
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, "0"));
  const hours = Math.floor(seconds / 3_600);

  return hours > 0 ? `${hours}:${parts.join(":")}` : parts.join(":").replace(/^0/, "");
}

/** Time until the track ends at the current speed. A paused browser reports a speed of 0. */
export function secondsLeft({ length = 0, playbackRate }: Player, position: number) {
  return Math.max(0, Math.round((length - position) / (playbackRate || 1)));
}

export function clockTime(time: number) {
  const date = new Date(time);

  return [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
}

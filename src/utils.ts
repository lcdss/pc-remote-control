import type { PlayerInfo } from "./types";

const isTauri = "__TAURI_INTERNALS__" in window;
const isMobile = /Android/.test(navigator.userAgent);

export const isTauriMobile = isTauri && isMobile;
export const isTauriDesktop = isTauri && !isMobile;

export function secondsToTime(seconds: number) {
  const date = new Date(0);

  date.setSeconds(seconds);

  const parts = date.toISOString().substring(11, 19).split(":");

  if (parts[0] === "00") {
    parts.shift();
  }

  return parts.map((part, index) => (index === 0 ? Number(part) : part)).join(":");
}

/** Time until the track ends at the current speed. A paused browser reports a speed of 0. */
export function secondsLeft({ length = 0, playbackRate }: PlayerInfo, position: number) {
  return (length - position) / (playbackRate || 1);
}

export function clockTime(time: number) {
  return new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

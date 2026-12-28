import { playersReadAt } from "../events";
import type { PlayerInfo } from "../types";
import { createNow } from "./create-now";

/** The player's position in seconds. The PC only reports it now and then, so time fills the gap. */
export function createPosition(player: () => PlayerInfo) {
  const now = createNow();

  return () => {
    const { status, position = 0, playbackRate = 1, length = 0 } = player();
    const elapsed = Math.max(0, now() - playersReadAt()) / 1_000;
    const expected = status === "playing" ? position + elapsed * playbackRate : position;

    return Math.floor(Math.min(expected, length));
  };
}

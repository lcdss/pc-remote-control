import { type Connection, connection, type WakeTarget } from "./connection";
import { showError } from "./messages";
import { ask, RequestError } from "./socket";

const PAIR_TIMEOUT = 10_000;
const COVER_TIMEOUT = 10_000;
/** A monitor can be waiting behind a preset. */
const MONITOR_TIMEOUT = 30_000;

/** Asks the PC to do something, and tells the user when it doesn't. Resolves with whether it did. */
async function run(type: string, data?: unknown, timeout?: number) {
  try {
    await ask(type, data, timeout);
    return true;
  } catch (error) {
    const reason = error instanceof RequestError ? error.reason : null;
    showError(reason ? `That didn't work: ${reason}` : "The PC didn't answer");
    return false;
  }
}

export type PlayerCommand =
  | { command: "play" | "pause" | "next" | "previous" | "fullscreen" | "raise" | "quit" }
  | { command: "volume" | "position" | "rate"; value: number };

export const controlPlayer = (name: string, command: PlayerCommand) => run("player", { name, ...command });
export const mute = (muted: boolean) => run("mute", muted);
export const changeVolume = (volume: number) => run("volume", volume);
export const changeBrightness = (id: string, brightness: number) =>
  run("monitor", { id, change: { brightness } }, MONITOR_TIMEOUT);
export const renameInput = (monitor: string, code: number, name: string) =>
  run("renameInput", { monitor, code, name }, MONITOR_TIMEOUT);

/** Null when the PC refuses the code. Rejects when it can't be reached. */
export async function pair(address: string, code: string) {
  const response = await fetch(`http://${address}/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(PAIR_TIMEOUT),
  });

  return response.ok ? ((await response.json()) as { key: string; wake?: WakeTarget }) : null;
}

export async function loadCoverArt(player: string) {
  const { address, key } = connection() as Connection;
  const response = await fetch(`http://${address}/art/${encodeURIComponent(player)}`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(COVER_TIMEOUT),
  });

  if (!response.ok) {
    throw new Error(`No cover art: ${response.status}`);
  }

  return response.blob();
}

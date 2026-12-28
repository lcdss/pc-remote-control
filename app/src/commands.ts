import { type Connection, connection, type WakeTarget } from "./connection";
import { showError } from "./messages";
import { ask, RequestError } from "./socket";
import type { MonitorChange, PresetContent } from "./types";

const PAIR_TIMEOUT = 10_000;
const COVER_TIMEOUT = 10_000;
/** A monitor can be waiting behind a preset. */
const MONITOR_TIMEOUT = 30_000;

interface RunOptions {
  timeout?: number;
  /** What to say when the PC refuses, instead of its reason. */
  refusal?: string;
}

/** Asks the PC to do something, and tells the user when it doesn't. Resolves with whether it did. */
async function run(type: string, data?: unknown, { timeout, refusal }: RunOptions = {}) {
  try {
    await ask(type, data, timeout);
    return true;
  } catch (error) {
    const reason = error instanceof RequestError ? error.reason : null;
    showError(reason ? (refusal ?? `That didn't work: ${reason}`) : "The PC didn't answer");
    return false;
  }
}

export type PlayerCommand =
  | { command: "play" | "pause" | "next" | "previous" | "fullscreen" | "raise" | "quit" }
  | { command: "volume" | "position" | "rate"; value: number };

export const controlPlayer = (name: string, command: PlayerCommand) => run("player", { name, ...command });
export const mute = (muted: boolean) => run("mute", muted);
export const changeVolume = (volume: number) => run("volume", volume);
export const changeOutput = (name: string) => run("output", name);
export const changeMonitor = (id: string, change: MonitorChange) =>
  run("monitor", { id, change }, { timeout: MONITOR_TIMEOUT });
export const renameInput = (monitor: string, code: number, name: string) =>
  run("renameInput", { monitor, code, name }, { timeout: MONITOR_TIMEOUT });
export const applyPreset = ({ id, name }: { id: string; name: string }) =>
  run("applyPreset", id, { timeout: MONITOR_TIMEOUT, refusal: `Some of ${name} didn't apply` });
export const createPreset = (content: PresetContent) => run("createPreset", content);
export const replacePreset = (id: string, content: PresetContent) => run("replacePreset", { id, content });
export const removePreset = (id: string) => run("removePreset", id);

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

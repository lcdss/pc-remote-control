import { type Connection, connection, deviceName, type WakeTarget } from "./connection";
import { showError } from "./messages";
import { ask, RequestError } from "./socket";
import type { MonitorChange, PresetContent, SystemAction } from "./types";

const PAIR_TIMEOUT = 5_000;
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
    tellFailure(error, refusal);
    return false;
  }
}

function tellFailure(error: unknown, refusal?: string) {
  const reason = error instanceof RequestError ? error.reason : null;
  showError(reason ? (refusal ?? `That didn't work: ${reason}`) : "The PC didn't answer");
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

export const lock = () => run("lock");
/** The delay is in minutes. */
export const runPower = (action: SystemAction, delay: number) => run("power", { action, delay });
export const runAfterTrack = (action: SystemAction, player: string) => run("afterTrack", { action, player });
export const cancelPower = () => run("cancelPower");

/** Like `run`, for what the PC answers with. Resolves with null when it doesn't. */
async function request<T>(type: string) {
  try {
    return (await ask(type)) as T;
  } catch (error) {
    tellFailure(error);
    return null;
  }
}

/** Changes how the PC lists this device. */
export const rename = (name: string) => run("rename", name);

/** What this device needs to turn the PC on. Null when that's off on the PC, and undefined when the PC can't tell. */
export async function readWake() {
  try {
    return ((await ask("wake")) as WakeTarget | undefined) ?? null;
  } catch {
    return undefined;
  }
}

export interface ThisPc {
  name: string;
  /** Null without a network. */
  address: string | null;
  /** The network adapter whose settings keep phones from turning this PC on. */
  adapterWithoutWake: string | null;
}

export const readThisPc = () => request<ThisPc>("thisPc");
/** Shows a new code on this PC. */
export const startPairing = () => run("startPairing");
/** Disconnects every paired device. */
export const resetAccess = () => run("resetAccess");

const TOO_MANY_ATTEMPTS = 429;

function post(address: string, path: string, body: unknown) {
  return fetch(`http://${address}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(PAIR_TIMEOUT),
  });
}

/**
 * Makes the PC show a code for this device. One that is already waiting stays, unless this wants a
 * new one. Resolves with false after too many wrong codes. Rejects when the PC can't be reached.
 */
export async function requestCode(address: string, { wantsNew = false } = {}) {
  const response = await post(address, "/pair/code", { name: deviceName(), wantsNew });

  if (!response.ok && response.status !== TOO_MANY_ATTEMPTS) {
    throw new Error(`No code: ${response.status}`);
  }

  return response.ok;
}

/** Null when the PC refuses the code. Rejects when it can't be reached. */
export async function pair(address: string, code: string) {
  const response = await post(address, "/pair", { code });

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

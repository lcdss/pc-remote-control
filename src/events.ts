import { useEffect, useState } from "react";
import { openEvents } from "./api";
import type { Connection } from "./connection";
import type { Device, Monitor, PlayerInfo, Preset, Sound, SystemSchedule } from "./types";

const RECONNECT_DELAY = 3_000;
const CONNECT_TIMEOUT = 5_000;
/** The server sends a line at least every 15 seconds. */
const SILENCE_TIMEOUT = 30_000;

type RemoteEvent =
  | { type: "players"; data: PlayerInfo[] }
  | { type: "sound"; data: Sound | null }
  | { type: "schedules"; data: SystemSchedule[] }
  | { type: "monitors"; data: Monitor[] }
  | { type: "presets"; data: Preset[] }
  | { type: "devices"; data: Device[] };

export interface RemoteState {
  status: "connecting" | "connected" | "unreachable";
  players: PlayerInfo[];
  sound: Sound | null;
  schedules: SystemSchedule[];
  monitors: Monitor[];
  presets: Preset[];
  devices: Device[];
}

const INITIAL_STATE: RemoteState = {
  status: "connecting",
  players: [],
  sound: null,
  schedules: [],
  monitors: [],
  presets: [],
  devices: [],
};

/** Follows the server's state for as long as the component is mounted. */
export function useRemoteState({ address, key }: Connection) {
  const [state, setState] = useState(INITIAL_STATE);

  useEffect(() => {
    const controller = new AbortController();
    const update = (changes: Partial<RemoteState>) => {
      if (!controller.signal.aborted) {
        setState((current) => ({ ...current, ...changes }));
      }
    };

    void follow(controller.signal, update);

    return () => controller.abort();
  }, [address, key]);

  return state;
}

async function follow(signal: AbortSignal, update: (changes: Partial<RemoteState>) => void) {
  while (!signal.aborted) {
    try {
      await readEvents(signal, ({ type, data }) => update({ status: "connected", [type]: data }));
    } catch (err) {
      console.error(err);
    }

    update({ status: "unreachable" });
    await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY));
  }
}

async function readEvents(signal: AbortSignal, onEvent: (event: RemoteEvent) => void) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  let timer = setTimeout(abort, CONNECT_TIMEOUT);

  signal.addEventListener("abort", abort);

  try {
    const response = await openEvents(controller.signal);
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let pending = "";

    while (reader) {
      const { done, value } = await reader.read();

      if (done) {
        return;
      }

      clearTimeout(timer);
      timer = setTimeout(abort, SILENCE_TIMEOUT);

      const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
      pending = lines.pop() ?? "";

      for (const line of lines.filter(Boolean)) {
        onEvent(JSON.parse(line));
      }
    }
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

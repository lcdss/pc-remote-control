import { createEffect, createSignal, createStore, reconcile } from "solid-js";
import { openEvents } from "./api";
import type { Connection } from "./connection";
import { showMessage } from "./messages";
import { dueAction, forgetSchedule, noticeSignOfLife, POWER, rememberSchedule } from "./power";
import type { Device, Monitor, Notice, PlayerInfo, Preset, Sound, SystemAction, SystemSchedule } from "./types";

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
  | { type: "devices"; data: Device[] }
  | { type: "notice"; data: Notice };

interface RemoteState {
  players: PlayerInfo[];
  sound: Sound | null;
  schedules: SystemSchedule[];
  monitors: Monitor[];
  presets: Preset[];
  devices: Device[];
}

type Status =
  | { name: "connecting" }
  | { name: "connected" }
  /** With the action that was due, when the PC went down on schedule. */
  | { name: "unreachable"; reason: SystemAction | null };

/** What the PC last reported. Only the event stream writes to it. */
const [remote, setRemote] = createStore<RemoteState>({
  players: [],
  sound: null,
  schedules: [],
  monitors: [],
  presets: [],
  devices: [],
});
const [status, setStatus] = createSignal<Status>({ name: "connecting" });
/** When the players' positions were read. */
const [playersReadAt, setPlayersReadAt] = createSignal(0);

export { playersReadAt, remote, status };

const NOTICE_REASON = { skipped: "was skipped", stopped: "was stopped", closed: "was closed" };

function receive(event: RemoteEvent) {
  switch (event.type) {
    case "players":
      setPlayersReadAt(Date.now());
      setRemote((state) => {
        reconcile(event.data, "name")(state.players);
      });
      break;
    case "sound":
      setRemote((state) => {
        if (state.sound && event.data) {
          reconcile(event.data, "name")(state.sound);
        } else {
          state.sound = event.data;
        }
      });
      break;
    case "schedules":
      rememberSchedule(event.data[0]);
      setRemote((state) => {
        reconcile(event.data, "action")(state.schedules);
      });
      break;
    case "notice": {
      const { action, track, reason } = event.data;
      showMessage(`${POWER[action].label} canceled: ${track} ${NOTICE_REASON[reason]}`);
      break;
    }
    case "monitors":
      setRemote((state) => {
        reconcile(event.data, "id")(state.monitors);
      });
      break;
    case "presets":
      setRemote((state) => {
        reconcile(event.data, "id")(state.presets);
      });
      break;
    case "devices":
      setRemote((state) => {
        reconcile(event.data, "id")(state.devices);
      });
  }
}

/** Follows the PC's state for as long as the component is mounted. */
export function followRemote(connection: () => Connection) {
  createEffect(
    () => [connection().address, connection().key],
    () => {
      const controller = new AbortController();
      void follow(controller.signal);

      return () => controller.abort();
    },
  );
}

async function follow(signal: AbortSignal) {
  setStatus({ name: "connecting" });

  while (!signal.aborted) {
    try {
      await readLines(signal, (line) => {
        noticeSignOfLife();
        setStatus((current) => (current.name === "connected" ? current : { name: "connected" }));

        if (line) {
          receive(JSON.parse(line));
        }
      });
    } catch (err) {
      if (!signal.aborted) {
        console.error(err);
      }
    }

    if (signal.aborted) {
      return;
    }

    setStatus((current) => (current.name === "unreachable" ? current : { name: "unreachable", reason: dueAction() }));
    forgetSchedule();
    await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY));
  }
}

/** Blank lines only tell that the PC is still there. */
async function readLines(signal: AbortSignal, onLine: (line: string) => void) {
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

      if (done || signal.aborted) {
        return;
      }

      clearTimeout(timer);
      timer = setTimeout(abort, SILENCE_TIMEOUT);

      const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
      pending = lines.pop() ?? "";
      lines.forEach(onLine);
    }
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

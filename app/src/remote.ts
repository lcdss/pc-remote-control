import { cleanup, lifecycle, network, signal, wakeCount } from "nsh";
import { Application } from "nsh/desktop";
import { type Connection, connection, forgetKey, isLocal, readLocalConnection } from "./connection";
import { doubtSession, type Ending, followOnce, type RemoteEvent } from "./socket";
import type { Device, Monitor, Player, Preset, Schedule, Sound } from "./types";
import { watch } from "./watch";

const RECONNECT_DELAY = 3_000;

/** What the PC last reported. Only the connection writes to it. */
export const players = signal<Player[]>([]);
export const sound = signal<Sound | null>(null);
export const schedules = signal<Schedule[]>([]);
export const monitors = signal<Monitor[]>([]);
export const presets = signal<Preset[]>([]);
export const devices = signal<Device[]>([]);

export const status = signal<"connecting" | "connected" | "unreachable">("connecting");

/** Ends the wait before the next attempt. */
let retryNow: (() => void) | null = null;

function receive(event: RemoteEvent) {
  status.set("connected");

  switch (event.type) {
    case "players":
      players.set(event.data);
      break;
    case "sound":
      sound.set(event.data);
      break;
    case "schedules":
      schedules.set(event.data);
      break;
    case "monitors":
      monitors.set(event.data);
      break;
    case "presets":
      presets.set(event.data);
      break;
    case "devices":
      devices.set(event.data);
  }
}

/** Follows the PC's state for as long as the component is mounted. */
export function followRemote() {
  watch(
    () => `${connection()?.address} ${connection()?.key}`,
    () => {
      const target = connection();

      if (!target?.key) {
        return;
      }

      const controller = new AbortController();
      void follow(target, target.key, controller.signal);
      cleanup(() => controller.abort());
    },
  );

  // Sockets and timers don't live through the background, a sleep or another network
  watch(
    () => `${lifecycle() === "background"} ${wakeCount()} ${network().kind}`,
    () => {
      if (lifecycle() !== "background") {
        retryNow?.();
        doubtSession();
      }
    },
  );
}

async function follow(target: Connection, key: string, abort: AbortSignal) {
  status.set("connecting");

  while (!abort.aborted) {
    const ending = await followOnce(target, abort, receive);

    if (abort.aborted) {
      return;
    }

    await handleEnding(ending, key);

    if (abort.aborted) {
      return;
    }

    status.set("unreachable");
    await pause(abort);
  }
}

async function handleEnding(ending: Ending, key: string) {
  if (ending === "quitting" && isLocal) {
    Application.quit();
  }

  if (ending !== "rejected") {
    return;
  }

  if (isLocal) {
    await readLocalConnection().catch(console.error);
  } else {
    forgetKey(key);
  }
}

function pause(abort: AbortSignal) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      retryNow = null;
      resolve();
    };
    const timer = setTimeout(finish, RECONNECT_DELAY);

    retryNow = finish;
    abort.addEventListener("abort", finish);
  });
}

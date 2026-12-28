import { cleanup, lifecycle, network, signal, wakeCount } from "nsh";
import { Application } from "nsh/desktop";
import { readWake } from "./commands";
import { type Connection, connection, forgetKey, isLocal, readLocalConnection, setConnection } from "./connection";
import { doubtSession, type Ending, followOnce, type RemoteEvent } from "./socket";
import { clearMessage, showMessage } from "./messages";
import { POWER } from "./power";
import type { Device, Monitor, Notice, PairingCode, Player, Preset, Schedule, Sound, SystemAction } from "./types";
import { watch } from "./watch";

const RECONNECT_DELAY = 3_000;

/** What the PC last reported. Only the connection writes to it. */
export const players = signal<Player[]>([]);
/** When the players' positions were read. */
export const playersReadAt = signal(0);
export const sound = signal<Sound | null>(null);
export const schedules = signal<Schedule[]>([]);
export const monitors = signal<Monitor[]>([]);
export const presets = signal<Preset[]>([]);
export const devices = signal<Device[]>([]);

type Pairing = PairingCode & { expiresAt: number };

export const pairing = signal<Pairing | null>(null);

export const status = signal<"connecting" | "connected" | "unreachable">("connecting");

/** Whether someone is logged in to the PC. Until then there is nothing to control. */
export const hasSession = signal(true);

/** Whether the PC is on without its service. */
export const isAppClosed = signal(false);

/** The service ends a while before the PC does, and that isn't a closed app. */
let isStopping = false;

/** What took the PC down, when that's known. */
export const downReason = signal<SystemAction | null>(null);

const NOTICE_REASON = { skipped: "was skipped", stopped: "was stopped", closed: "was closed" };

/** Ends the wait before the next attempt. */
let retryNow: (() => void) | null = null;

function tellNotice({ action, track, reason }: Notice) {
  showMessage(`${POWER[action].label} canceled: ${track} ${NOTICE_REASON[reason]}`);
}

function receivePairing(code: PairingCode | null) {
  const from = pairing()?.from;

  if (!code && from) {
    showMessage(`${from} connected`);
  }

  pairing.set(code && { ...code, expiresAt: Date.now() + code.expiresIn });
}

function receive(event: RemoteEvent) {
  if (event.type === "goingDown") {
    isStopping = true;
    downReason.set(event.data);
    // The next screen says it, and the message would cover its button
    clearMessage();
    return;
  }

  isStopping = false;
  isAppClosed.set(false);

  if (event.type === "session") {
    hasSession.set(event.data);
    void refreshWake();
  }

  status.set("connected");
  downReason.set(null);

  switch (event.type) {
    case "players":
      playersReadAt.set(Date.now());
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
      break;
    case "pairing":
      receivePairing(event.data);
      break;
    case "notice":
      tellNotice(event.data);
  }
}

/** The PC's network adapter, or its settings, can have changed since this device paired. */
async function refreshWake() {
  if (isLocal) {
    return;
  }

  const wake = await readWake();
  const target = connection();

  if (wake !== undefined && target?.key) {
    setConnection({ ...target, wake: wake ?? undefined });
  }
}

function noteFailure(ending: Ending) {
  if (ending === "unanswered") {
    isStopping = false;
  }

  isAppClosed.set(ending === "quitting" || (ending === "refused" && !isStopping));
}

/** Follows the PC's state for as long as the component is mounted. */
export function followRemote() {
  watch(
    // The window gets a new key while connected, and goes on
    () => (isLocal ? connection()?.address : `${connection()?.address} ${connection()?.key}`),
    () => {
      if (!connection()?.key) {
        return;
      }

      const controller = new AbortController();
      void follow(controller.signal);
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

async function follow(abort: AbortSignal) {
  status.set("connecting");

  while (!abort.aborted) {
    const target = connection() as Connection;
    const ending = await followOnce(target, abort, receive);

    if (abort.aborted) {
      return;
    }

    // Its end isn't a device that paired
    pairing.set(null);
    noteFailure(ending);
    await handleEnding(ending, target.key ?? "");

    if (abort.aborted) {
      return;
    }

    const hasNewKey = connection()?.key !== target.key;

    if (hasNewKey) {
      continue;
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

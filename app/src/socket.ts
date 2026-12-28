import { PcLink } from "pc-link";
import { connect, type WebSocketConnection } from "websocket";
import type { Connection } from "./connection";
import type { Device, Monitor, Notice, PairingCode, Player, Preset, Schedule, Sound, SystemAction } from "./types";

const CONNECT_TIMEOUT = 5_000;
/** The service sends a line at least every 5 seconds. */
const SILENCE_TIMEOUT = 30_000;
/** How old the last line can be before a connection is doubted. */
const FRESH_FOR = 15_000;
const ANSWER_TIMEOUT = 10_000;

/** The PC is there, but nothing listens on its port. */
const REFUSED = "ECONNREFUSED";
/** What answers doesn't have the certificate this device paired with. */
const OTHER_PC = "ERR_OTHER_PC";

const CLOSE_KEY_REPLACED = 4001;
const CLOSE_QUITTING = 4003;

/** Tells the service which connection of this app is the newest. */
const APP = crypto.randomUUID();
let attempts = 0;

export type RemoteEvent =
  | { type: "alive" }
  | { type: "players"; data: Player[] }
  | { type: "sound"; data: Sound | null }
  | { type: "schedules"; data: Schedule[] }
  | { type: "monitors"; data: Monitor[] }
  | { type: "presets"; data: Preset[] }
  | { type: "devices"; data: Device[] }
  /** Null once a device pairs. Only for the window on the PC. */
  | { type: "pairing"; data: PairingCode | null }
  | { type: "notice"; data: Notice }
  /** Whether someone is logged in to the PC. The first event of every connection. */
  | { type: "session"; data: boolean }
  /** The last thing before the connection closes. */
  | { type: "goingDown"; data: SystemAction };

/** `refused` and `unanswered` are attempts that never connected. */
export type Ending = "lost" | "rejected" | "quitting" | "refused" | "unanswered";

/** Without a reason, the PC never answered. */
export class RequestError extends Error {
  constructor(readonly reason: string | null) {
    super(reason ?? "The PC didn't answer");
  }
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: RequestError) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface Session {
  write: (text: string) => void;
  drop: () => void;
  heardAt: number;
  pending: Map<number, Pending>;
}

interface Answer {
  id: number;
  error?: string;
  value?: unknown;
}

let session: Session | null = null;
let lastId = 0;

/** Asks the PC for something. Rejects with a `RequestError`. */
export function ask(type: string, data?: unknown, timeout = ANSWER_TIMEOUT): Promise<unknown> {
  const current = session;

  if (!current) {
    return Promise.reject(new RequestError(null));
  }

  lastId += 1;
  const id = lastId;
  const sentAt = Date.now();

  return new Promise((resolve, reject) => {
    const giveUp = () => {
      current.pending.delete(id);
      reject(new RequestError(null));

      if (current.heardAt < sentAt) {
        current.drop();
      }
    };

    current.pending.set(id, { resolve, reject, timer: setTimeout(giveUp, timeout) });
    current.write(JSON.stringify({ id, type, data }));
  });
}

/** Drops a connection that has been silent, as after the device slept. */
export function doubtSession() {
  if (session && Date.now() - session.heardAt > FRESH_FOR) {
    session.drop();
  }
}

/** Follows the PC until the connection ends. */
export async function followOnce(
  target: Connection,
  signal: AbortSignal,
  onEvent: (event: RemoteEvent) => void,
): Promise<Ending> {
  let socket: WebSocketConnection;

  try {
    socket = await open(target);
  } catch (error) {
    return failureOf(error as { status?: number; code?: string });
  }

  if (signal.aborted) {
    closeQuietly(socket);
    return "lost";
  }

  return listen(socket, signal, onEvent);
}

function failureOf({ status, code }: { status?: number; code?: string }): Ending {
  switch (status ?? code) {
    case 401:
    case OTHER_PC:
      return "rejected";
    case REFUSED:
      return "refused";
    default:
      return status ? "lost" : "unanswered";
  }
}

async function open({ address, key, certificate = "", name }: Connection) {
  attempts += 1;
  const query = new URLSearchParams({ app: APP, attempt: String(attempts) });

  if (name) {
    query.set("device", name);
  }

  const headers = { Authorization: `Bearer ${key}` };
  // Encrypted from there to the PC
  const port = await PcLink.openTunnel(address, certificate);
  const opening = connect(`ws://127.0.0.1:${port}/socket?${query}`, { headers });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), CONNECT_TIMEOUT);
  });

  try {
    const socket = await Promise.race([opening, timeout]);

    if (!socket) {
      // nsh can't cancel it
      opening.then(closeQuietly, () => {});
      throw new Error("The PC took too long to connect");
    }

    return socket;
  } finally {
    clearTimeout(timer);
  }
}

function listen(socket: WebSocketConnection, signal: AbortSignal, onEvent: (event: RemoteEvent) => void) {
  return new Promise<Ending>((resolve) => {
    const pending = new Map<number, Pending>();
    let silence: ReturnType<typeof setTimeout> | undefined;
    let isOver = false;

    const end = (ending: Ending) => {
      if (isOver) {
        return;
      }

      isOver = true;
      clearTimeout(silence);
      session = null;
      closeQuietly(socket);
      pending.forEach(({ reject, timer }) => {
        clearTimeout(timer);
        reject(new RequestError(null));
      });
      resolve(ending);
    };
    const drop = () => end("lost");

    const current: Session = {
      write: (text) => void socket.write(text).catch(drop),
      drop,
      heardAt: Date.now(),
      pending,
    };
    session = current;
    signal.addEventListener("abort", drop);

    const read = async () => {
      while (!isOver) {
        clearTimeout(silence);
        silence = setTimeout(drop, SILENCE_TIMEOUT);
        const line = await socket.read();

        if (isOver) {
          return;
        }

        if (line === null) {
          end(endingOf(socket.closeCode));
          return;
        }

        current.heardAt = Date.now();
        receive(String(line), pending, onEvent);
      }
    };

    read().catch(drop);
  });
}

function receive(line: string, pending: Map<number, Pending>, onEvent: (event: RemoteEvent) => void) {
  const event: RemoteEvent | { type: "answer"; data: Answer } = JSON.parse(line);

  if (event.type === "goingDown") {
    // Whatever asked for this worked, and the PC won't answer anymore
    pending.forEach(({ resolve, timer }) => {
      clearTimeout(timer);
      resolve(undefined);
    });
    pending.clear();
  }

  if (event.type !== "answer") {
    onEvent(event);
    return;
  }

  const { id, error, value } = event.data;
  const request = pending.get(id);

  if (!request) {
    return;
  }

  pending.delete(id);
  clearTimeout(request.timer);

  if (error === undefined) {
    request.resolve(value);
  } else {
    request.reject(new RequestError(error));
  }
}

function endingOf(closeCode: number | null): Ending {
  switch (closeCode) {
    case CLOSE_KEY_REPLACED:
      return "rejected";
    case CLOSE_QUITTING:
      return "quitting";
    default:
      return "lost";
  }
}

function closeQuietly(socket: WebSocketConnection) {
  socket.close().catch(() => {});
}

import type { Monitor, Notice, Player, Schedule, SystemAction } from "./src/types";

const CONTROL = "ws://127.0.0.1:18113/";

export const PC_ADDRESS = "127.0.0.1:18112";

interface Controls {
  reset: undefined;
  players: Partial<Player>[];
  monitors: Monitor[];
  schedules: Schedule[];
  notice: Notice;
  refuse: boolean;
  /** In milliseconds. */
  delay: number;
  goingDown: SystemAction;
  /** Whether someone is logged in. */
  session: boolean;
  drop: undefined;
  log: undefined;
  /** Gives the code the PC shows. */
  code: undefined;
  key: undefined;
  certificate: undefined;
}

/** Changes the pretend PC, and resolves with its answer. */
export function control<T extends keyof Controls>(type: T, data?: Controls[T]): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(CONTROL);
    socket.onopen = () => socket.send(JSON.stringify({ type, data }));
    socket.onerror = () => reject(new Error("The pretend PC isn't running. Use test.sh"));
    socket.onmessage = ({ data }) => {
      socket.close();
      const answer = JSON.parse(String(data));

      if (answer?.error) {
        reject(new Error(answer.error));
      } else {
        resolve(answer);
      }
    };
  });
}

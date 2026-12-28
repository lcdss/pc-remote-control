import { createMemo, createSignal } from "solid-js";
import { remote } from "../events";

/** Starts with the player that is playing, and stays on one until it closes or another is picked. */
export function createCurrentPlayer() {
  const [picked, setPicked] = createSignal<string | null>(null);

  const name = createMemo((previous?: string) => {
    const isRunning = (name: string | null | undefined) => remote.players.some((player) => player.name === name);

    if (isRunning(picked())) {
      return picked() ?? undefined;
    }

    if (isRunning(previous)) {
      return previous;
    }

    const playing = remote.players.find((player) => player.status === "playing");

    return (playing ?? remote.players[0])?.name;
  });

  const player = () => remote.players.find((player) => player.name === name());

  return [player, setPicked] as const;
}

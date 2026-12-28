import { createEffect, createSignal, Show } from "solid-js";
import { type Connection, setConnection, wake } from "../connection";
import { POWER } from "../power";
import { createPcSearch } from "../primitives/create-pc-search";
import type { SystemAction } from "../types";
import { isTauriMobile } from "../utils";
import { Icon } from "./ui";

/** A PC usually starts within a minute. */
const SLOW_AFTER = 60_000;

type Wake = "idle" | "waiting" | "slow" | "failed";

const WAKE_LABEL: Record<Wake, string> = {
  idle: "Turn on",
  waiting: "Starting",
  slow: "Try again",
  failed: "Try again",
};

const WAKE_TEXT: Record<Exclude<Wake, "idle">, [title: string, text: string]> = {
  waiting: ["Waiting for the PC", "Signal sent. Once the PC starts, log in to continue."],
  slow: ["Still waiting for the PC", "Try again, or check that the PC is plugged in."],
  failed: ["Couldn't send the signal", "Is this phone on your home network? Join it and try again."],
};

interface PcOffProps {
  connection: Connection;
  /** What took the PC down, when that's known. */
  reason: SystemAction | null;
  onChangeAddress: () => void;
}

export function PcOff(props: PcOffProps) {
  const [wakeState, setWakeState] = createSignal<Wake>("idle");
  const target = () => (isTauriMobile ? props.connection.wake : undefined);
  /** A rebooting PC starts by itself, so there is nothing to press. */
  const isRebooting = () => props.reason === "reboot" && wakeState() === "idle";

  createPcSearch(() => props.connection);

  createEffect(
    () => wakeState(),
    (state) => {
      if (state !== "waiting") {
        return;
      }

      const timer = setTimeout(() => setWakeState("slow"), SLOW_AFTER);

      return () => clearTimeout(timer);
    },
  );

  const turnOn = async () => {
    const wakeTarget = target();

    if (!wakeTarget) {
      return;
    }

    try {
      await wake(wakeTarget);
      setWakeState("waiting");
    } catch (err) {
      console.error(err);
      setWakeState("failed");
    }
  };

  const texts = (): [title: string, text: string] => {
    const state = wakeState();

    return state === "idle" ? describeOff(props.reason, Boolean(target())) : WAKE_TEXT[state];
  };

  const pairAgain = () => setConnection({ address: props.connection.address, name: props.connection.name });

  return (
    <div class="off">
      <div class="off-body">
        <Show when={isRebooting()}>
          <div class="power-key reboot-mark waiting" aria-hidden="true">
            <Icon name="restart-alt" />
          </div>
        </Show>
        <Show when={target() && !isRebooting()}>
          <button
            type="button"
            class={["power-key", { waiting: wakeState() === "waiting" }]}
            disabled={wakeState() === "waiting"}
            onClick={turnOn}
          >
            <Icon name="power-settings-new" />
            <span>{WAKE_LABEL[wakeState()]}</span>
          </button>
        </Show>
        <div class="intro" role="status">
          <h1 class="title">{texts()[0]}</h1>
          <p class="muted">{texts()[1]}</p>
        </div>
      </div>
      <div class="sheet-actions">
        <p class="small muted mono off-address">{props.connection.address}</p>
        <Show when={isTauriMobile && !target()}>
          <button type="button" class="btn" onClick={pairAgain}>
            Pair again
          </button>
        </Show>
        <button type="button" class="btn btn-quiet" onClick={() => props.onChangeAddress()}>
          Change address
        </button>
      </div>
    </div>
  );
}

function describeOff(reason: SystemAction | null, canWake: boolean): [title: string, text: string] {
  const title = reason ? POWER[reason].off : "Can't reach the PC";

  if (reason === "reboot") {
    return [title, "The remote comes back on its own. Log in on the PC if it asks."];
  }

  if (!isTauriMobile) {
    return [title, "The remote comes back once the PC is on and reachable."];
  }

  if (!canWake) {
    return [title, "This phone can't turn it on. Turn the PC on by hand, then pair this phone again to fix that."];
  }

  if (reason) {
    return [title, "Turn it on from here while this phone is on your home network."];
  }

  return [
    title,
    "It may be off, or this phone may be on another network. If its address changed, the app finds it for you.",
  ];
}

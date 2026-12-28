import { createEffect, createSignal, onSettled } from "solid-js";

/** Collects quick steps, because a monitor takes up to 0.6 s for each change. */
const SETTLE_DELAY = 300;
/** The PC answers before it reports the new value. */
const REPORT_TIMEOUT = 1_000;

interface HeldValueOptions {
  /** What the PC last reported. */
  reported: () => number;
  send: (value: number) => Promise<unknown>;
  /** How far a report can be from the sent value and still confirm it. */
  tolerance?: number;
  /** Follows the held value. Nothing is held on null. */
  onHold?: (value: number | null) => void;
}

export interface HeldValue {
  value: () => number;
  /** The same, but already with changes made in this very moment. Steps count from it. */
  latest: () => number;
  /** Shows a value without sending it, as while dragging. */
  hold: (value: number) => void;
  /** Sends a value now. */
  commit: (value: number) => Promise<void>;
  /** Sends a value once the changes pause. */
  settle: (value: number) => void;
}

/** Keeps the chosen value on screen until the PC reports it back. */
export function createHeldValue(options: HeldValueOptions): HeldValue {
  const [held, setHeld] = createSignal<number | null>(null);
  // A signal only changes on the next flush
  let target: number | null = null;
  let version = 0;
  let isAnswered = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;

  const change = (value: number | null) => {
    target = value;
    version += 1;
    isAnswered = false;
    clearTimeout(releaseTimer);
    setHeld(value);
    options.onHold?.(value);
  };

  const isConfirmedBy = (reported: number) =>
    target !== null && Math.abs(reported - target) <= (options.tolerance ?? 0);

  const commit = async (value: number) => {
    clearTimeout(settleTimer);
    settleTimer = undefined;
    change(value);
    const sent = version;

    try {
      await options.send(value);
    } catch (err) {
      if (sent === version) {
        change(null);
      }
      throw err;
    }

    if (sent !== version) {
      return;
    }

    if (isConfirmedBy(options.reported())) {
      change(null);
      return;
    }

    isAnswered = true;
    releaseTimer = setTimeout(() => change(null), REPORT_TIMEOUT);
  };

  const settle = (value: number) => {
    clearTimeout(settleTimer);
    change(value);
    settleTimer = setTimeout(() => void commit(value), SETTLE_DELAY);
  };

  createEffect(
    () => options.reported(),
    (reported) => {
      if (isAnswered && isConfirmedBy(reported)) {
        change(null);
      }
    },
  );

  onSettled(() => () => {
    clearTimeout(releaseTimer);

    // A sheet can close before its last step was sent
    if (settleTimer !== undefined && target !== null) {
      clearTimeout(settleTimer);
      void options.send(target);
    }

    options.onHold?.(null);
  });

  return {
    value: () => held() ?? options.reported(),
    latest: () => target ?? options.reported(),
    hold: change,
    commit,
    settle,
  };
}

import { cleanup, signal } from "nsh";
import { watch } from "./watch";

/** Collects quick steps, because a monitor takes up to 0.6 s for each change. */
const SETTLE_DELAY = 300;
/** Some players accept a value before they report it. */
const REPORT_TIMEOUT = 1_000;

interface HeldValueOptions {
  /** What the PC last reported. */
  reported: () => number;
  /** Resolves with whether the PC took it. */
  send: (value: number) => Promise<boolean>;
  /** How far a report can be from the sent value and still confirm it. */
  tolerance?: number;
  /** Hears every value held, and null once the PC's own shows again. */
  onHold?: (value: number | null) => void;
}

export interface HeldValue {
  value: () => number;
  /** Shows a value without sending it, as while dragging. */
  hold: (value: number) => void;
  /** Sends a value now. */
  commit: (value: number) => Promise<void>;
  /** Sends a value once the changes pause. */
  settle: (value: number) => void;
}

const waiting = new Set<() => Promise<unknown>>();

/** Sends the steps that still wait, before the window closes. */
export function flushHeldValues() {
  return Promise.all([...waiting].map((send) => send()));
}

/** Keeps the chosen value on screen until the PC reports it back. */
export function createHeldValue(options: HeldValueOptions): HeldValue {
  const held = signal<number | null>(null);
  let version = 0;
  let isAnswered = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;

  const change = (value: number | null) => {
    version += 1;
    isAnswered = false;
    clearTimeout(releaseTimer);
    held.set(value);
    options.onHold?.(value);
  };

  const isConfirmedBy = (reported: number) => {
    const target = held();

    return target !== null && Math.abs(reported - target) <= (options.tolerance ?? 0);
  };

  const stopWaiting = () => {
    clearTimeout(settleTimer);
    waiting.delete(sendWaiting);
  };

  const commit = async (value: number) => {
    stopWaiting();
    change(value);
    const sent = version;
    const isAccepted = await options.send(value);

    if (sent !== version) {
      return;
    }

    if (!isAccepted || isConfirmedBy(options.reported())) {
      change(null);
      return;
    }

    isAnswered = true;
    releaseTimer = setTimeout(() => change(null), REPORT_TIMEOUT);
  };

  const sendWaiting = async () => {
    const target = held();
    stopWaiting();

    if (target !== null) {
      await options.send(target);
    }
  };

  const settle = (value: number) => {
    stopWaiting();
    change(value);
    waiting.add(sendWaiting);
    settleTimer = setTimeout(() => void commit(value), SETTLE_DELAY);
  };

  watch(options.reported, (reported) => {
    if (isAnswered && isConfirmedBy(reported)) {
      change(null);
    }
  });

  cleanup(() => {
    clearTimeout(releaseTimer);

    // A sheet can close before its last step was sent
    if (waiting.has(sendWaiting)) {
      void sendWaiting();
    }

    options.onHold?.(null);
  });

  return { value: () => held() ?? options.reported(), hold: change, commit, settle };
}

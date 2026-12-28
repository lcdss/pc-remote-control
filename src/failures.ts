import { isHTTPError, isNetworkError, isTimeoutError } from "ky";
import { useSyncExternalStore } from "react";

const VISIBLE_FOR = 6_000;

const listeners = new Set<() => void>();

let current: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

function show(message: string | null) {
  current = message;
  clearTimeout(timer);

  if (message) {
    timer = setTimeout(() => show(null), VISIBLE_FOR);
  }

  for (const listener of listeners) {
    listener();
  }
}

function describe(error: unknown) {
  if (isHTTPError(error)) {
    // A rejected key already leads to the pairing screen
    return error.response.status === 401 ? null : `That didn't work: ${error.data || "unknown error"}`;
  }

  if (isNetworkError(error) || isTimeoutError(error)) {
    return "The PC didn't answer";
  }

  return "That didn't work";
}

/** Shows every failed command that no component handles itself. */
export function watchFailures() {
  window.addEventListener("unhandledrejection", ({ reason }) => {
    const message = describe(reason);

    if (message) {
      show(message);
    }
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

export function useFailure() {
  return useSyncExternalStore(subscribe, () => current);
}

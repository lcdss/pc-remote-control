import { signal } from "nsh";
import { changeMonitor } from "./commands";
import { createHeldValue } from "./held-value";
import { monitors } from "./remote";
import type { Monitor } from "./types";

/** What the slider for all monitors is moving each one to, by monitor id. */
const targets = signal<Record<string, number>>({});

export function monitorsOn() {
  return monitors().filter((monitor) => monitor.power);
}

function average(values: number[]) {
  return Math.round(values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1));
}

export function createMonitorBrightness(monitor: () => Monitor | undefined) {
  return createHeldValue({
    reported: () => {
      const { id = "", brightness = 0 } = monitor() ?? {};

      return targets()[id] ?? brightness;
    },
    send: async (brightness) => {
      const id = monitor()?.id;

      return id !== undefined && changeMonitor(id, { brightness });
    },
  });
}

/** Moves every monitor that is on by the same amount, from where they were before the first change. */
export function createAllBrightness() {
  let start: { id: string; brightness: number }[] | null = null;

  const hold = (value: number | null) => {
    if (value === null) {
      start = null;
      targets.set({});
      return;
    }

    start ??= monitorsOn().map(({ id, brightness }) => ({ id, brightness }));
    const difference = value - average(start.map(({ brightness }) => brightness));
    const moved = start.map(({ id, brightness }) => [id, Math.min(Math.max(brightness + difference, 0), 100)]);
    targets.set(Object.fromEntries(moved));
  };

  return createHeldValue({
    reported: () => average(monitorsOn().map(({ brightness }) => brightness)),
    onHold: hold,
    // The PC changes and reports them one at a time
    send: async () => {
      const changes = Object.entries(targets()).map(([id, brightness]) => changeMonitor(id, { brightness }));
      const accepted = await Promise.all(changes);

      return accepted.every(Boolean);
    },
  });
}

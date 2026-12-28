import { createSignal } from "solid-js";
import { changeMonitor } from "../api";
import { remote } from "../events";
import type { Monitor } from "../types";
import { createHeldValue } from "./create-held-value";

/** What the "all monitors" slider is moving each monitor to, by monitor id. */
const [targets, setTargets] = createSignal<Record<string, number>>({});

export function monitorsOn() {
  return remote.monitors.filter((monitor) => monitor.power);
}

function average(values: number[]) {
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function createMonitorBrightness(monitor: () => Monitor | undefined) {
  return createHeldValue({
    reported: () => {
      const { id = "", brightness = 0 } = monitor() ?? {};

      return targets()[id] ?? brightness;
    },
    send: async (brightness) => {
      const id = monitor()?.id;

      return id && changeMonitor(id, { brightness });
    },
  });
}

/** Moves every monitor that is on by the same amount, from where they were before the first change. */
export function createAllBrightness() {
  let start: { id: string; brightness: number }[] | null = null;
  let current: Record<string, number> = {};

  const reported = () => average(monitorsOn().map((monitor) => monitor.brightness));

  return createHeldValue({
    reported,
    onHold: (value) => {
      if (value === null) {
        start = null;
        current = {};
        setTargets(current);
        return;
      }

      start ??= monitorsOn().map(({ id, brightness }) => ({ id, brightness }));
      const difference = value - average(start.map(({ brightness }) => brightness));
      const moved = start.map(({ id, brightness }) => [id, Math.min(Math.max(brightness + difference, 0), 100)]);
      current = Object.fromEntries(moved);
      setTargets(current);
    },
    // The PC changes and reports them one at a time
    send: () => Promise.all(Object.entries(current).map(([id, brightness]) => changeMonitor(id, { brightness }))),
  });
}

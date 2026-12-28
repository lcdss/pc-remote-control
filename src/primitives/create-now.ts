import { createSignal, onSettled } from "solid-js";

/** The current time, updated every second. */
export function createNow() {
  const [now, setNow] = createSignal(Date.now());

  onSettled(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);

    return () => clearInterval(timer);
  });

  return now;
}

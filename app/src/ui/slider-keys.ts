import type { KeyEvent } from "nsh";

/** They would also scroll the page. */
const CAPTURED_KEYS = ["left", "right", "up", "down", "pageup", "pagedown", "home", "end"];

interface SliderKeysOptions {
  min: () => number;
  max: () => number;
  step: () => number;
  page: () => number;
  stepBy: (difference: number) => void;
  set: (value: number) => void;
}

/** The keys every slider has, as props for its view. */
export function createSliderKeys({ min, max, step, page, stepBy, set }: SliderKeysOptions) {
  const actions: Record<string, () => void> = {
    ArrowRight: () => stepBy(step()),
    ArrowUp: () => stepBy(step()),
    ArrowLeft: () => stepBy(-step()),
    ArrowDown: () => stepBy(-step()),
    PageUp: () => stepBy(page()),
    PageDown: () => stepBy(-page()),
    Home: () => set(min()),
    End: () => set(max()),
  };

  return {
    captureKeys: CAPTURED_KEYS,
    onKeyDown: ({ key }: KeyEvent) => actions[key]?.(),
  };
}

import { computed, effect, untracked } from "nsh";

/** Runs again only when the source's value changes, whatever else `run` reads. */
export function watch<T>(source: () => T, run: (value: T) => void) {
  const value = computed(source);

  effect(() => {
    const current = value();
    untracked(() => run(current));
  });
}

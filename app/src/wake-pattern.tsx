import { createMotion, View } from "nsh";

const ROWS = 16;
const ROW_DELAY = 60;
const FADE = 80;
const PULSE = 1_600;
const CELLS = 48;

interface Run {
  start: number;
  length: number;
}

/** Where the address has its ones, each run of them drawn as one block. */
export function wakeRuns(mac: string): Run[] {
  const bits = mac
    .split(":")
    .map((byte) => Number.parseInt(byte, 16).toString(2).padStart(8, "0"))
    .join("");

  return [...bits.matchAll(/1+/g)].map((run) => ({ start: run.index, length: run[0].length }));
}

/** The message that wakes the PC: six solid bytes, then its address 16 times, one cell per bit. */
export function WakePattern(props: { mac: string }) {
  const rows = Array.from({ length: ROWS }, (_, index) => index + 1);
  const pulse = createMotion({
    enter: { keyframes: { opacity: [1, 0.35, 1] } },
    delay: ROWS * ROW_DELAY + FADE,
    duration: PULSE,
    iterations: "infinite",
  });

  return (
    <View class="gap-[3px] self-stretch bg-ink py-2">
      <View class="h-2 bg-signal" style={pulse.style} />
      <Each of={rows}>{(row) => <WakeRow runs={wakeRuns(props.mac)} delay={row() * ROW_DELAY} />}</Each>
    </View>
  );
}

function WakeRow(props: { runs: Run[]; delay: number }) {
  const fade = createMotion({
    enter: { keyframes: { opacity: [0, 1] } },
    delay: props.delay,
    duration: FADE,
  });

  return (
    <View class="h-2" style={fade.style}>
      <Each of={props.runs}>
        {(run) => (
          <View
            class="absolute inset-y-0 bg-blush"
            style={{ left: `${(run().start / CELLS) * 100}%`, width: `${(run().length / CELLS) * 100}%` }}
          />
        )}
      </Each>
    </View>
  );
}

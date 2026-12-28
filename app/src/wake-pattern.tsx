import { createMotion, type JSX, View } from "nsh";
import { WAKE_INTERVAL } from "./connection";

const ROWS = 16;
const ROW_DELAY = 60;
/** Of the interval, for one row to light up. */
const FADE = 0.03;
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

  return (
    <View class="gap-[3px] self-stretch bg-ink py-2">
      <WakeRow delay={0}>
        <View class="h-2 bg-signal" />
      </WakeRow>
      <Each of={rows}>
        {(row) => (
          <WakeRow delay={row() * ROW_DELAY}>
            <Each of={wakeRuns(props.mac)}>
              {(run) => (
                <View
                  class="absolute inset-y-0 bg-blush"
                  style={{ left: `${(run().start / CELLS) * 100}%`, width: `${(run().length / CELLS) * 100}%` }}
                />
              )}
            </Each>
          </WakeRow>
        )}
      </Each>
    </View>
  );
}

/** Lights up each time the message is sent. */
function WakeRow(props: { delay: number; children?: JSX.Element }) {
  const resend = createMotion({
    enter: {
      keyframes: {
        opacity: [
          { offset: 0, value: 0.2 },
          { offset: FADE, value: 1 },
          { offset: 1, value: 1 },
        ],
      },
    },
    delay: props.delay,
    duration: WAKE_INTERVAL,
    iterations: "infinite",
  });

  return (
    <View class="h-2" style={resend.style}>
      {props.children}
    </View>
  );
}

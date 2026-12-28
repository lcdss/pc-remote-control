import { PanResponder, type PressEvent, signal, Text, View } from "nsh";
import { controlPlayer } from "./commands";
import { createHeldValue } from "./held-value";
import { createPosition, secondsToTime } from "./time";
import type { Player } from "./types";
import { createSliderKeys } from "./ui";

const DRAG_THRESHOLD = 4;
const SCROLL_THRESHOLD = 10;
const THUMB = 18;

/** Unlike a fader, a tap jumps to where it lands. */
export function Seek(props: { player: Player; isInline?: boolean }) {
  const position = createPosition(() => props.player);
  const held = createHeldValue({
    reported: position,
    send: (value) => controlPlayer(props.player.name, { command: "position", value }),
    // It keeps playing until the PC reports back
    tolerance: 3,
  });
  const width = signal(0);
  const length = () => props.player.length ?? 0;
  const at = () => Math.min(held.value(), length());
  const travel = () => Math.max(width() - THUMB, 1);
  const thumb = () => (at() / Math.max(length(), 1)) * travel();
  const inRange = (value: number) => Math.round(Math.min(Math.max(value, 0), length()));

  let startValue = 0;
  let dragged: number | null = null;

  const stopDrag = () => {
    if (dragged !== null) {
      void held.commit(dragged);
      dragged = null;
    }
  };

  const { panHandlers } = PanResponder.create({
    onPanResponderGrant: () => {
      startValue = at();
      dragged = null;
    },
    onPanResponderMove: (_, { dx }) => {
      dragged = inRange(startValue + (dx / travel()) * length());
      held.hold(dragged);
    },
    onPanResponderRelease: stopDrag,
    onPanResponderTerminate: stopDrag,
  });

  const jump = (event: PressEvent) => {
    const share = (event.position.x - THUMB / 2) / travel();
    void held.commit(inRange(share * length()));
  };

  const stepBy = (difference: number) => held.settle(inRange(at() + difference));
  const keys = createSliderKeys({
    min: () => 0,
    max: length,
    step: () => 1,
    page: () => length() / 10,
    stepBy,
    set: held.settle,
  });

  const bar = () => (
    <View
      accessible
      focusable
      role="adjustable"
      accessibilityLabel="Position"
      accessibilityValue={{
        min: 0,
        max: length(),
        now: at(),
        text: `${secondsToTime(at())} of ${secondsToTime(length())}`,
      }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ actionName }) => stepBy(actionName === "increment" ? 10 : -10)}
      {...keys}
      panActivation={{ activeOffsetX: DRAG_THRESHOLD, failOffsetY: SCROLL_THRESHOLD }}
      {...panHandlers}
      onPress={jump}
      onLayout={(event) => width.set(event.bounds.size.width)}
      class={`justify-center rounded-[6px] focus-visible:ring-[3px] focus-visible:ring-ring ${props.isInline ? "h-8 flex-1" : "h-11"}`}
    >
      <View class="h-1.5 rounded-full bg-track" />
      <View class="absolute left-0 h-1.5 rounded-full bg-foreground" style={{ width: thumb() + THUMB / 2 }} />
      <View class="absolute rounded-full bg-foreground" style={{ left: thumb(), width: THUMB, height: THUMB }} />
    </View>
  );
  const time = (seconds: () => number) => (
    <Text class="font-mono text-[13px] text-muted-foreground">{secondsToTime(seconds())}</Text>
  );

  return props.isInline ? (
    <View class="flex-row items-center gap-3">
      {time(at)}
      {bar()}
      {time(length)}
    </View>
  ) : (
    <View>
      {bar()}
      <View class="-mt-2 flex-row justify-between">
        {time(at)}
        {time(length)}
      </View>
    </View>
  );
}

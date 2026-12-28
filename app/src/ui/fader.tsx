import { type KeyEvent, PanResponder, signal, Text, View, type WheelEvent } from "nsh";
import type { HeldValue } from "../held-value";
import { Key } from "./button";
import { Icon, type IconName } from "./icon";

const DRAG_THRESHOLD = 4;
/** A finger that moved this far down is scrolling the page. */
const SCROLL_THRESHOLD = 10;
/** Touchpads send many small moves, a mouse wheel one line per notch. */
const POINTS_PER_STEP = 50;
const THUMB_WIDTH = 4;
const PAGE = 10;

interface FaderProps {
  label: string;
  held: HeldValue;
  icon?: IconName;
  min?: number;
  max?: number;
  step?: number;
  /** How much the keys at the ends change. */
  nudge?: number;
  format?: (value: number) => string;
  /** Without keys, the mouse wheel makes the small changes. */
  hasKeys?: boolean;
}

/** A thick slider that drags from where it is, so a stray tap changes nothing. */
export function Fader(props: FaderProps) {
  const min = () => props.min ?? 0;
  const max = () => props.max ?? 100;
  const step = () => props.step ?? 1;
  const nudge = () => props.nudge ?? 5;
  const hasKeys = () => props.hasKeys ?? true;
  const value = () => props.held.value();
  const text = () => (props.format ?? percent)(value());
  const width = signal(0);
  const filled = () => ((value() - min()) / (max() - min())) * width();
  const thumb = () => Math.max(0, Math.min(filled(), width() - THUMB_WIDTH));

  const snap = (value: number) => {
    const inRange = Math.min(Math.max(value, min()), max());
    const steps = Math.round((inRange - min()) / step());

    return Number((min() + steps * step()).toFixed(2));
  };

  const stepBy = (difference: number) => props.held.settle(snap(value() + difference));

  let startValue = 0;
  let dragged: number | null = null;

  // A canceled drag still sends its value
  const stopDrag = () => {
    if (dragged !== null) {
      void props.held.commit(dragged);
      dragged = null;
    }
  };

  const { panHandlers } = PanResponder.create({
    onPanResponderGrant: () => {
      startValue = value();
      dragged = null;
    },
    onPanResponderMove: (_, { dx }) => {
      dragged = snap(startValue + (dx / width()) * (max() - min()));
      props.held.hold(dragged);
    },
    onPanResponderRelease: stopDrag,
    onPanResponderTerminate: stopDrag,
  });

  let wheelMoved = 0;

  const onWheel = ({ delta, deltaMode }: WheelEvent) => {
    wheelMoved -= deltaMode === "lines" ? delta.y : delta.y / POINTS_PER_STEP;
    const steps = Math.trunc(wheelMoved);

    if (steps !== 0) {
      wheelMoved -= steps;
      stepBy(steps * step());
    }
  };

  const onKeyDown = ({ key }: KeyEvent) => {
    const difference = KEY_STEPS[key];

    if (difference !== undefined) {
      stepBy(difference * step());
    } else if (key === "Home") {
      props.held.settle(min());
    } else if (key === "End") {
      props.held.settle(max());
    }
  };

  const nudgeKey = (direction: 1 | -1) => (
    <Key
      icon={direction > 0 ? "add" : "remove"}
      label={`${direction > 0 ? "Raise" : "Lower"} ${props.label}`}
      size={24}
      class="w-12 rounded-none"
      onPress={() => stepBy(direction * nudge())}
    />
  );

  return (
    <View class="gap-1.5">
      <View class="flex-row items-center gap-2">
        <If when={props.icon}>{(icon) => <Icon name={icon()} />}</If>
        <Text class="flex-1 font-semibold text-foreground">{props.label}</Text>
        <Text class="font-mono text-foreground">{text()}</Text>
      </View>
      <View class="flex-row gap-0.5 overflow-hidden rounded-(--radius)">
        <If when={hasKeys()}>{nudgeKey(-1)}</If>
        <View
          accessible
          focusable
          role="adjustable"
          accessibilityLabel={props.label}
          accessibilityValue={{ min: min(), max: max(), now: value(), text: text() }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={({ actionName }) => stepBy(actionName === "increment" ? nudge() : -nudge())}
          captureKeys={CAPTURED_KEYS}
          onKeyDown={onKeyDown}
          panActivation={{ activeOffsetX: DRAG_THRESHOLD, failOffsetY: SCROLL_THRESHOLD }}
          {...panHandlers}
          onLayout={(event) => width.set(event.bounds.size.width)}
          class="h-11 flex-1 cursor-ew-resize bg-key focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring"
        >
          {/* On the view above, panActivation would leave the wheel to the page */}
          <View class="absolute inset-0" onWheel={hasKeys() ? undefined : onWheel}>
            <View class="absolute inset-y-0 left-0 bg-blush" style={{ width: filled() }} />
            <View class="absolute inset-y-0 bg-foreground" style={{ left: thumb(), width: THUMB_WIDTH }} />
          </View>
        </View>
        <If when={hasKeys()}>{nudgeKey(1)}</If>
      </View>
    </View>
  );
}

const KEY_STEPS: Record<string, number> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
  PageUp: PAGE,
  PageDown: -PAGE,
};
/** They would also scroll the page. */
const CAPTURED_KEYS = ["left", "right", "up", "down", "pageup", "pagedown", "home", "end"];

function percent(value: number) {
  return `${value}%`;
}

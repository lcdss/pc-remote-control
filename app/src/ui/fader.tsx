import { type JSX, PanResponder, signal, Text, View, type WheelEvent } from "nsh";
import type { HeldValue } from "../held-value";
import { Key } from "./button";
import { Icon, type IconName } from "./icon";
import { createSliderKeys } from "./slider-keys";

const DRAG_THRESHOLD = 4;
/** A finger that moved this far down is scrolling the page. */
const SCROLL_THRESHOLD = 10;
/** Touchpads send many small moves, a mouse wheel one line per notch. */
const POINTS_PER_STEP = 50;
const THUMB_WIDTH = 4;
const PAGE_STEPS = 10;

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
  /** Shows the value without the color of an active one. */
  isMuted?: boolean;
  /** Shown instead of the label and its icon. */
  title?: string;
  /** At the end of the first line. */
  extra?: JSX.Element;
  isSlim?: boolean;
}

/** A thick slider that drags from where it is, so a stray tap changes nothing. */
export function Fader(props: FaderProps) {
  const min = () => props.min ?? 0;
  const max = () => props.max ?? 100;
  const step = () => props.step ?? 1;
  const nudge = () => props.nudge ?? 5;
  const hasKeys = () => props.hasKeys ?? true;
  const value = () => props.held.value();
  const gap = () => {
    if (props.isSlim) {
      return "gap-1";
    }

    return props.title ? "gap-2" : "gap-1.5";
  };
  const text = () => (props.format ?? percent)(value());
  const height = () => (props.isSlim ? "h-9 min-h-9" : "h-11");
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

  const keys = createSliderKeys({
    min,
    max,
    step,
    page: () => step() * PAGE_STEPS,
    stepBy,
    set: props.held.settle,
  });

  const nudgeKey = (direction: 1 | -1) => (
    <Key
      icon={direction > 0 ? "add" : "remove"}
      label={`${direction > 0 ? "Raise" : "Lower"} ${props.label}`}
      size={24}
      class={`w-12 rounded-none ${height()}`}
      onPress={() => stepBy(direction * nudge())}
    />
  );

  return (
    <View class={gap()}>
      <View class="flex-row items-center gap-2">
        <If when={props.icon && !props.title}>
          <Icon name={props.icon as IconName} />
        </If>
        <Text class={`font-semibold text-foreground ${props.title ? "" : "flex-1"}`}>{props.title ?? props.label}</Text>
        <Text class="font-mono text-foreground">{text()}</Text>
        <If when={props.extra}>
          <View class="flex-1 items-end">{props.extra}</View>
        </If>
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
          {...keys}
          panActivation={{ activeOffsetX: DRAG_THRESHOLD, failOffsetY: SCROLL_THRESHOLD }}
          {...panHandlers}
          onLayout={(event) => width.set(event.bounds.size.width)}
          class={`flex-1 cursor-ew-resize bg-key focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring ${height()}`}
        >
          {/* On the view above, panActivation would leave the wheel to the page */}
          <View class="absolute inset-0" onWheel={hasKeys() ? undefined : onWheel}>
            <View class="absolute inset-y-0 left-0" classList={{ "bg-blush": !props.isMuted }} style={{ width: filled() }} />
            <View class="absolute inset-y-0 bg-foreground" style={{ left: thumb(), width: THUMB_WIDTH }} />
          </View>
        </View>
        <If when={hasKeys()}>{nudgeKey(1)}</If>
      </View>
    </View>
  );
}

function percent(value: number) {
  return `${value}%`;
}

import { type Element, Show } from "solid-js";
import type { IconName } from "../../icons";
import type { HeldValue } from "../../primitives/create-held-value";
import { Icon } from "./icon";

const DRAG_THRESHOLD = 4;
/** Trackpads send many small moves, a mouse wheel few large ones. */
const WHEEL_PER_STEP = 50;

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
  /** A heading that replaces the label. */
  title?: string;
  /** Follows the value. */
  extra?: Element;
  /** Without keys, the mouse wheel makes the small changes. */
  hasKeys?: boolean;
}

/** A thick slider that drags from where it is, so a stray tap changes nothing. */
export function Fader(props: FaderProps) {
  const min = () => props.min ?? 0;
  const max = () => props.max ?? 100;
  const step = () => props.step ?? 1;
  const hasKeys = () => props.hasKeys ?? true;
  const text = () => (props.format ?? percent)(props.held.value());
  const position = () => ((props.held.value() - min()) / (max() - min())) * 100;

  const snap = (value: number) => {
    const inRange = Math.min(Math.max(value, min()), max());
    const steps = Math.round((inRange - min()) / step());

    return Number((min() + steps * step()).toFixed(2));
  };

  const stepBy = (difference: number) => props.held.settle(snap(props.held.latest() + difference));

  const startDrag = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    if (event.button !== 0) {
      return;
    }

    const bar = event.currentTarget;
    const startX = event.clientX;
    const startValue = props.held.latest();
    const valuePerPixel = (max() - min()) / bar.getBoundingClientRect().width;
    let dragged: number | null = null;

    const move = ({ clientX }: PointerEvent) => {
      const distance = clientX - startX;

      if (dragged === null && Math.abs(distance) < DRAG_THRESHOLD) {
        return;
      }

      dragged = snap(startValue + distance * valuePerPixel);
      props.held.hold(dragged);
    };

    const stop = () => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", stop);
      bar.removeEventListener("pointercancel", stop);

      if (dragged !== null) {
        void props.held.commit(dragged);
      }
    };

    bar.setPointerCapture(event.pointerId);
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", stop);
    bar.addEventListener("pointercancel", stop);
  };

  let wheelMoved = 0;

  const onWheel = (event: WheelEvent) => {
    if (hasKeys()) {
      return;
    }

    event.preventDefault();
    wheelMoved -= event.deltaY;
    const steps = Math.trunc(wheelMoved / WHEEL_PER_STEP);

    if (steps !== 0) {
      wheelMoved -= steps * WHEEL_PER_STEP;
      stepBy(steps * step());
    }
  };

  const stepKey = (direction: 1 | -1) => (
    <button
      type="button"
      class="key"
      aria-label={`${direction > 0 ? "Raise" : "Lower"} ${props.label}`}
      onClick={() => stepBy(direction * (props.nudge ?? 5))}
    >
      <Icon name={direction > 0 ? "add" : "remove"} />
    </button>
  );

  return (
    <div class="fader">
      <div class="fader-head">
        <Show
          when={props.title}
          fallback={
            <span class="fader-label">
              <Show when={props.icon}>{(icon) => <Icon name={icon()} />}</Show>
              {props.label}
            </span>
          }
        >
          <h2 class="section-title">{props.title}</h2>
        </Show>
        <output>{text()}</output>
        {props.extra}
      </div>
      <div class="fader-row joined">
        <Show when={hasKeys()}>{stepKey(-1)}</Show>
        <div
          class="fader-bar"
          style={{ "--p": `${position()}%` }}
          onPointerDown={startDrag}
          ref={(bar) => bar.addEventListener("wheel", onWheel, { passive: false })}
        >
          <input
            type="range"
            min={min()}
            max={max()}
            step={step()}
            value={props.held.value()}
            aria-label={props.label}
            aria-valuetext={text()}
            onInput={(event) => props.held.settle(event.currentTarget.valueAsNumber)}
          />
        </div>
        <Show when={hasKeys()}>{stepKey(1)}</Show>
      </div>
    </div>
  );
}

function percent(value: number) {
  return `${value}%`;
}

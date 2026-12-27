import clsx from "clsx";
import { type ReactNode, useEffect, useRef, useState } from "react";

export interface SliderProps {
  min?: number;
  max?: number;
  step?: number;
  value: number;
  className?: string;
  renderValue?: (value: number) => ReactNode;
  leftAddon?: ((value: number) => ReactNode) | ReactNode;
  rightAddon?: ((value: number) => ReactNode) | ReactNode;
  onChange?: (newValue: number) => Promise<unknown>;
}

export function Slider({
  min = 0,
  max = 100,
  step = 1,
  value,
  className,
  renderValue,
  leftAddon,
  rightAddon,
  onChange,
}: SliderProps) {
  // The chosen value stays on screen until the server reports a new one
  const [chosen, setChosen] = useState<number | null>(null);
  const dragging = useRef(false);
  const shown = chosen ?? value;

  useEffect(() => {
    if (!dragging.current) {
      setChosen(null);
    }
  }, [value]);

  const startDragging = () => {
    dragging.current = true;
  };

  const stopDragging = async () => {
    dragging.current = false;

    try {
      await onChange?.(shown);
    } catch (err) {
      console.error(err);
      setChosen(null);
    }
  };

  return (
    <div className={clsx("text-center", className)}>
      <div className="flex items-center space-x-2">
        {typeof leftAddon === "function" ? leftAddon(shown) : leftAddon}
        <input
          className="w-full cursor-pointer accent-rose-600"
          type="range"
          min={min}
          max={max}
          step={step}
          value={shown}
          onChange={(e) => setChosen(e.target.valueAsNumber)}
          onMouseDown={startDragging}
          onTouchStart={startDragging}
          onMouseUp={stopDragging}
          onTouchEnd={stopDragging}
        />
        {typeof rightAddon === "function" ? rightAddon(shown) : rightAddon}
      </div>
      {renderValue?.(shown)}
    </div>
  );
}

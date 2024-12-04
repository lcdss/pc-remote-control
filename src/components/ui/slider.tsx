import clsx from "clsx";
import { type ReactNode, useEffect, useState } from "react";

export interface SliderProps {
  min?: number;
  max?: number;
  step?: number;
  initialValue?: number;
  value?: number;
  className?: string;
  renderValue?: (value: number) => ReactNode;
  leftAddon?: ((value: number) => ReactNode) | ReactNode;
  rightAddon?: ((value: number) => ReactNode) | ReactNode;
  onChange?: (newValue: number) => void;
}

export function Slider({
  min = 0,
  max = 100,
  step = 1,
  value,
  className,
  initialValue = 50,
  renderValue,
  leftAddon,
  rightAddon,
  onChange,
}: SliderProps) {
  const [newValue, setNewValue] = useState(() => value ?? initialValue);
  const [changingValue, setChangingValue] = useState(false);

  useEffect(() => {
    if (value && !changingValue) {
      setNewValue(value);
    }
  }, [value, changingValue]);

  return (
    <div className={clsx("text-center", className)}>
      <div className="flex items-center space-x-2">
        {typeof leftAddon === "function" ? leftAddon(newValue) : leftAddon}
        <input
          className="w-full cursor-pointer accent-rose-600"
          type="range"
          min={min}
          max={max}
          step={step}
          value={newValue}
          onChange={(e) => {
            setNewValue(e.target.valueAsNumber);
          }}
          onMouseDown={() => {
            setChangingValue(true);
          }}
          onTouchStart={() => {
            setChangingValue(true);
          }}
          onMouseUp={() => {
            onChange?.(newValue);
            setChangingValue(false);
          }}
          onTouchEnd={() => {
            onChange?.(newValue);
            setChangingValue(false);
          }}
        />
        {typeof rightAddon === "function" ? rightAddon(newValue) : rightAddon}
      </div>
      {renderValue?.(newValue)}
    </div>
  );
}

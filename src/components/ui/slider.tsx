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
  leftAddon?: ReactNode;
  rightAddon?: ReactNode;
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

  useEffect(() => {
    if (value) {
      setNewValue(value);
    }
  }, [value]);

  return (
    <div className={clsx("text-center", className)}>
      <div className="flex items-center space-x-2">
        {leftAddon}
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
          onMouseUp={() => {
            onChange?.(newValue);
          }}
          onTouchEnd={() => {
            onChange?.(newValue);
          }}
        />
        {rightAddon}
      </div>
      {renderValue?.(newValue)}
    </div>
  );
}

import { type ReactNode, useEffect, useState } from "react";

export interface SliderProps {
  min?: number;
  max?: number;
  initialValue?: number;
  value?: number;
  showValue?: boolean;
  leftAddon?: ReactNode;
  rightAddon?: ReactNode;
  onChange?: (newValue: number) => void;
}

export function Slider({
  min = 0,
  max = 100,
  value,
  initialValue = 50,
  showValue = false,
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
    <div className="text-center">
      <div className="flex items-center space-x-2">
        {leftAddon}
        <input
          className="w-full cursor-pointer accent-rose-600"
          type="range"
          min={min}
          max={max}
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
      {showValue && <span className="text-center">{newValue.toFixed(0)}</span>}
    </div>
  );
}

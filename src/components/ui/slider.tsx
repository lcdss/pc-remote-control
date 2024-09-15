import { type ReactNode, useState } from "react";

export interface SliderProps {
  min?: number;
  max?: number;
  initialValue?: number;
  showValue?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  onChange?: (newValue: number) => void;
}

export function Slider({
  min = 0,
  max = 100,
  initialValue = 50,
  showValue = false,
  leftIcon,
  rightIcon,
  onChange,
}: SliderProps) {
  const [value, setValue] = useState(initialValue);

  return (
    <div className="text-center">
      <div className="flex items-center space-x-2">
        {leftIcon}
        <input
          className="w-full cursor-pointer accent-rose-600"
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(e) => {
            setValue(e.target.valueAsNumber);
          }}
          onMouseUp={() => {
            onChange?.(value);
          }}
          onTouchEnd={() => {
            onChange?.(value);
          }}
        />
        {rightIcon}
      </div>
      {showValue && <span className="text-center">{value.toFixed(0)}</span>}
    </div>
  );
}

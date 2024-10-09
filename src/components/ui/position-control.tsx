import { secondsToTime } from "../../utils";
import { Slider } from "./slider";

export interface PositionControlProps {
  className?: string;
  value: number;
  max: number;
  onChange?: (value: number) => void;
}

export function PositionControl({ className, value, max, onChange }: PositionControlProps) {
  return (
    <Slider
      className={className}
      value={value}
      max={max}
      leftAddon={<span className="mr-1 text-xs">{secondsToTime(value)}</span>}
      rightAddon={<span className="ml-1 text-xs">{secondsToTime(max)}</span>}
      onChange={onChange}
    />
  );
}

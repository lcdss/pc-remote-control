import { secondsToTime } from "../../utils";
import { Slider } from "./slider";

export interface PositionControlProps {
  className?: string;
  value: number;
  max: number;
  onChange?: (value: number) => Promise<unknown>;
}

export function PositionControl({ className, value, max, onChange }: PositionControlProps) {
  return (
    <Slider
      className={className}
      value={value}
      max={max}
      leftAddon={(newValue) => <span className="mr-1 text-xs">{secondsToTime(newValue)}</span>}
      rightAddon={<span className="ml-1 text-xs">{secondsToTime(max)}</span>}
      onChange={onChange}
    />
  );
}

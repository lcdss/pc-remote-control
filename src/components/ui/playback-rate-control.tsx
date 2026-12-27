import { Slider } from "./slider";

export interface PlaybackRateControlProps {
  value: number;
  max: number;
  min: number;
  onChange?: (value: number) => Promise<unknown>;
}

export function PlaybackRateControl({ value, min, max, onChange }: PlaybackRateControlProps) {
  return (
    <Slider
      value={value}
      step={0.1}
      max={max}
      min={min}
      onChange={onChange}
      renderValue={(value) => <span className="text-sm">{value.toFixed(1)}</span>}
    />
  );
}

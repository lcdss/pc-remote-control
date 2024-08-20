import { Slider } from "./slider";

export interface VolumeControlProps {
  value?: number;
  onChange?: (value: number) => void;
}

export function VolumeControl({ value, onChange }: VolumeControlProps) {
  return (
    <Slider
      showValue
      initialValue={value}
      leftIcon={
        value === 0 ? (
          <div className="i-material-symbols:volume-off text-3xl"></div>
        ) : (
          <div className="i-material-symbols:volume-down text-3xl"></div>
        )
      }
      rightIcon={<div className="i-material-symbols:volume-up text-3xl"></div>}
      onChange={onChange}
    />
  );
}

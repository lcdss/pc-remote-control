import { Slider } from "./slider";

export interface VolumeControlProps {
  value: number;
  onChange?: (value: number) => void;
}

export function VolumeControl({ value, onChange }: VolumeControlProps) {
  function rederIcon() {
    if (value === 0) {
      return <span className="i-material-symbols:volume-off text-3xl" />;
    }

    if (value === 100) {
      return <span className="i-material-symbols:volume-up text-3xl" />;
    }

    return <span className="i-material-symbols:volume-down text-3xl" />;
  }

  return <Slider initialValue={value} leftAddon={rederIcon()} onChange={onChange} />;
}

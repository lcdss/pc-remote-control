import { Slider } from "./slider";

export interface BrightnessControlProps {
  value: number;
  onChange?: (value: number) => Promise<unknown>;
}

export function BrightnessControl({ value, onChange }: BrightnessControlProps) {
  return (
    <Slider
      value={value}
      leftAddon={(value) => <span className={`${icon(value)} text-3xl`} />}
      rightAddon={(value) => <span className="w-10 text-right text-xs">{value}%</span>}
      onChange={onChange}
    />
  );
}

function icon(value: number) {
  if (value < 25) {
    return "i-material-symbols:brightness-4";
  }

  if (value > 75) {
    return "i-material-symbols:brightness-5";
  }

  return "i-material-symbols:brightness-6";
}

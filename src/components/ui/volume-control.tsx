import { IconButton } from "./icon-button";
import { Slider } from "./slider";

export interface VolumeControlProps {
  value: number;
  muted?: boolean;
  /** Makes the icon a mute button. */
  onMute?: (muted: boolean) => Promise<unknown>;
  onChange?: (value: number) => Promise<unknown>;
}

export function VolumeControl({ value, muted = false, onMute, onChange }: VolumeControlProps) {
  const icon = volumeIcon(muted ? 0 : value);

  return (
    <Slider
      value={value}
      leftAddon={
        onMute ? (
          <IconButton title={muted ? "Unmute" : "Mute"} size="text-3xl" icon={icon} onClick={() => onMute(!muted)} />
        ) : (
          <span className={`${icon} text-3xl`} />
        )
      }
      onChange={onChange}
    />
  );
}

function volumeIcon(value: number) {
  if (value === 0) {
    return "i-material-symbols:volume-off";
  }

  return value === 100 ? "i-material-symbols:volume-up" : "i-material-symbols:volume-down";
}

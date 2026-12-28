import type { IconName } from "../icons";

export function volumeIcon(volume: number): IconName {
  if (volume === 0) {
    return "volume-off";
  }

  return volume < 50 ? "volume-down" : "volume-up";
}

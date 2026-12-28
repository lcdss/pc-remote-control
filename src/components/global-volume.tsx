import { changeGlobalVolume } from "../api";
import { VolumeControl } from "./ui";

export function GlobalVolume({ value }: { value: number }) {
  return <VolumeControl value={value} onChange={(value) => changeGlobalVolume({ value })} />;
}

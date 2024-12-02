import useSWRImmutable from "swr/immutable";
import { changeGlobalVolume, getGlobalVolume } from "../api";
import { VolumeControl } from "./ui";

export function GlobalVolume() {
  const { data } = useSWRImmutable("/system/volume", getGlobalVolume, {
    refreshInterval: 250,
    dedupingInterval: 250,
    errorRetryInterval: 250,
  });

  const onVolumeChange = async (value: number) => {
    await changeGlobalVolume({ value });
  };

  if (!data) {
    return null;
  }

  return <VolumeControl value={data.value} onChange={onVolumeChange} />;
}

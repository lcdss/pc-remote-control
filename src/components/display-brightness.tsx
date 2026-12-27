import useSWRImmutable from "swr/immutable";
import { changeDisplayBrightness, getDisplayBrightness } from "../api";
import { Slider } from "./ui";

export function DisplayBrightness() {
  const { data, mutate } = useSWRImmutable("/system/display/brightness", getDisplayBrightness);

  if (!data) {
    return null;
  }

  const onBrightnessChange = async (value: number) => {
    await changeDisplayBrightness({ value });
    await mutate({ value }, { revalidate: false });
  };

  return (
    <Slider
      className="my-4"
      value={data.value}
      leftAddon={(value) => <span className={`${brightnessIcon(value)} text-3xl`} />}
      onChange={onBrightnessChange}
    />
  );
}

function brightnessIcon(value: number) {
  if (value < 25) {
    return "i-material-symbols:brightness-4";
  }

  if (value > 75) {
    return "i-material-symbols:brightness-5";
  }

  return "i-material-symbols:brightness-6";
}

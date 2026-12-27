import { useState } from "react"
import { changeDisplayBrightness } from "../api";
import { Slider } from "./ui";

export function DisplayBrightness() {
  const [value, setValue] = useState(50);

  const onBrightnessChange = async (value: number) => {
    try {
      await changeDisplayBrightness({ value });
      setValue(value)
    } catch {
      console.error('Could not change the display brigtness')
    }
  };

  const renderIcon = () => {
    if (value < 25) {
      return <span className="i-material-symbols:brightness-4 text-3xl" />
    }

    if (value > 75) {
      return <span className="i-material-symbols:brightness-5 text-3xl" />
    }

    return <span className="i-material-symbols:brightness-6 text-3xl" />
  }

  return <Slider className="my-4" value={value} leftAddon={renderIcon()} onChange={onBrightnessChange} />;
}

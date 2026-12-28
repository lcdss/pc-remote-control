import { changeGlobalVolume, changeSoundOutput, mute } from "../api";
import type { Sound } from "../types";
import { VolumeControl } from "./ui";

export function SoundControl({ sound }: { sound: Sound }) {
  const { volume, muted, output, outputs } = sound;

  return (
    <div className="flex flex-col gap-2 p-2">
      <VolumeControl value={volume} muted={muted} onMute={mute} onChange={(value) => changeGlobalVolume({ value })} />
      {outputs.length > 1 && (
        <select
          className="w-full px-2 py-3"
          aria-label="Sound output"
          value={output}
          onChange={(e) => changeSoundOutput(e.target.value)}
        >
          {outputs.map(({ name, description }) => (
            <option key={name} value={name}>
              {description}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

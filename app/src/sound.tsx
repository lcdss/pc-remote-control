import { Text, View } from "nsh";
import { changeOutput, changeVolume, mute } from "./commands";
import { createHeldValue } from "./held-value";
import type { Sound } from "./types";
import { Fader, type IconName, Key, ListChoices } from "./ui";

export function volumeIcon(volume: number): IconName {
  if (volume === 0) {
    return "volume-off";
  }

  return volume < 50 ? "volume-down" : "volume-up";
}

export function MuteKey(props: { sound: Sound }) {
  const label = () => (props.sound.muted ? "Unmute" : "Mute");

  return (
    <Key
      icon={props.sound.muted ? "volume-off" : volumeIcon(props.sound.volume)}
      label={label()}
      text={label()}
      isStacked
      isOn={props.sound.muted}
      size={22}
      class="w-16"
      onPress={() => void mute(!props.sound.muted)}
    />
  );
}

/** Muting keeps the level, so the slider still shows it. */
export function VolumeFader(props: { sound: Sound; hasKeys?: boolean }) {
  const held = createHeldValue({ reported: () => props.sound.volume, send: changeVolume });

  return (
    <Fader
      label={props.sound.muted ? "PC volume, muted" : "PC volume"}
      held={held}
      hasKeys={props.hasKeys}
      isMuted={props.sound.muted}
    />
  );
}

export function SoundOutputs(props: { sound: Sound }) {
  const options = () => props.sound.outputs.map(({ name, description }) => ({ value: name, label: description }));

  return (
    <If when={props.sound.outputs.length > 1}>
      <View class="gap-2">
        <Text role="header" class="font-semibold text-foreground">
          Sound output
        </Text>
        <ListChoices label="Sound output" options={options()} value={props.sound.output} onChange={changeOutput} />
      </View>
    </If>
  );
}

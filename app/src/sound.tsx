import { type JSX, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { changeOutput, changeVolume, mute } from "./commands";
import { createHeldValue } from "./held-value";
import { sound } from "./remote";
import { isNarrow } from "./screen";
import type { Sound } from "./types";
import { closeSheet, Fader, Icon, type IconName, Key, ListChoices, openSheet } from "./ui";

export function volumeIcon(volume: number): IconName {
  if (volume === 0) {
    return "volume-off";
  }

  return volume < 50 ? "volume-down" : "volume-up";
}

/** Inline, it sits on the line of the slider's title. */
export function MuteKey(props: { sound: Sound; isInline?: boolean }) {
  const label = () => (props.sound.muted ? "Unmute" : "Mute");
  const icon = () => (props.sound.muted ? "volume-off" : volumeIcon(props.sound.volume));

  return (
    <Key
      icon={props.isInline && isNarrow() ? undefined : icon()}
      label={label()}
      text={label()}
      isStacked={!props.isInline}
      isOn={props.sound.muted}
      size={props.isInline ? 20 : 22}
      class={props.isInline ? "px-3" : "w-16"}
      onPress={() => void mute(!props.sound.muted)}
    />
  );
}

/** Muting keeps the level, so the slider still shows it. */
export function VolumeFader(props: { sound: Sound; hasKeys?: boolean; title?: string; extra?: JSX.Element }) {
  const held = createHeldValue({ reported: () => props.sound.volume, send: changeVolume });

  return (
    <Fader
      label={props.sound.muted ? "PC volume, muted" : "PC volume"}
      held={held}
      hasKeys={props.hasKeys}
      title={props.title}
      extra={props.extra}
      isMuted={props.sound.muted}
    />
  );
}

export function SoundOutputs(props: { sound: Sound }) {
  return (
    <If when={props.sound.outputs.length > 1}>
      <View class="gap-2">
        <Text role="header" class="font-semibold text-foreground">
          Sound output
        </Text>
        <OutputChoices sound={props.sound} />
      </View>
    </If>
  );
}

function OutputChoices(props: { sound: Sound; onChoose?: () => void }) {
  const options = () => props.sound.outputs.map(({ name, description }) => ({ value: name, label: description }));

  const choose = (name: string) => {
    props.onChoose?.();
    void changeOutput(name);
  };

  return <ListChoices label="Sound output" options={options()} value={props.sound.output} onChange={choose} />;
}

/** One line for the PC's window, which opens the list. */
export function SoundOutputRow(props: { sound: Sound }) {
  const current = () => props.sound.outputs.find(({ name }) => name === props.sound.output);
  const open = () => openSheet("Sound output", () => <OutputSheet />);

  return (
    <If when={props.sound.outputs.length > 1}>
      <BaseButton
        onPress={open}
        class="min-h-14 flex-row items-center justify-between gap-2 rounded-(--radius) bg-key px-3 py-2 hover:bg-key-hover active:bg-key-hover focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        <View class="flex-1 gap-0.5">
          <Text class="text-[13px] font-semibold text-muted-foreground">Sound output</Text>
          <Text class="truncate text-sm font-semibold text-foreground">{current()?.description}</Text>
        </View>
        <Icon name="keyboard-arrow-down" />
      </BaseButton>
    </If>
  );
}

function OutputSheet() {
  return <If when={sound()}>{(sound) => <OutputChoices sound={sound()} onChoose={closeSheet} />}</If>;
}

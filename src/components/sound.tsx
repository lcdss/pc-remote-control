import { type Element, For, Show } from "solid-js";
import { changeGlobalVolume, changeSoundOutput, mute } from "../api";
import { remote } from "../events";
import { createHeldValue } from "../primitives/create-held-value";
import type { Sound } from "../types";
import { Choice, closeSheet, Fader, Icon, openSheet } from "./ui";
import { volumeIcon } from "./volume-icon";

export function MuteKey(props: { sound: Sound }) {
  const label = () => (props.sound.muted ? "Unmute" : "Mute");

  return (
    <button
      type="button"
      class={["key", "mute-key", { "is-muted": props.sound.muted }]}
      onClick={() => mute(!props.sound.muted)}
    >
      <Icon name={props.sound.muted ? "volume-off" : volumeIcon(props.sound.volume)} />
      <span>{label()}</span>
    </button>
  );
}

interface VolumeFaderProps {
  sound: Sound;
  title?: Element;
  extra?: Element;
  hasKeys?: boolean;
}

/** Muting keeps the level, so the slider still shows it. */
export function VolumeFader(props: VolumeFaderProps) {
  const held = createHeldValue({
    reported: () => props.sound.volume,
    send: (value) => changeGlobalVolume({ value }),
  });

  return (
    <div class={{ "volume-muted": props.sound.muted }}>
      <Fader
        label={props.sound.muted ? "PC volume, muted" : "PC volume"}
        held={held}
        title={props.title}
        extra={props.extra}
        hasKeys={props.hasKeys}
      />
    </div>
  );
}

export function SoundOutputs(props: { sound: Sound }) {
  return (
    <Show when={props.sound.outputs.length > 1}>
      <fieldset class="outputs">
        <legend class="section-title">Sound output</legend>
        <OutputChoices sound={props.sound} />
      </fieldset>
    </Show>
  );
}

function OutputChoices(props: { sound: Sound; onChoose?: () => void }) {
  const choose = (name: string) => {
    props.onChoose?.();

    return changeSoundOutput(name);
  };

  return (
    <div class="choices list-choices">
      <For each={props.sound.outputs}>
        {(output) => (
          <Choice name="output" checked={output.name === props.sound.output} onChoose={() => void choose(output.name)}>
            {output.description}
          </Choice>
        )}
      </For>
    </div>
  );
}

/** One line for the PC window, which opens the list. */
export function SoundOutputRow(props: { sound: Sound }) {
  const current = () => props.sound.outputs.find(({ name }) => name === props.sound.output);
  const open = () => openSheet("Sound output", () => <OutputSheet />);

  return (
    <Show when={props.sound.outputs.length > 1}>
      <button type="button" class="key output-row" onClick={open}>
        <span class="od-field">
          <span class="muted">Sound output</span>
          <b class="od-truncate">{current()?.description}</b>
        </span>
        <Icon name="keyboard-arrow-down" />
      </button>
    </Show>
  );
}

function OutputSheet() {
  return <Show when={remote.sound}>{(sound) => <OutputChoices sound={sound()} onChoose={closeSheet} />}</Show>;
}

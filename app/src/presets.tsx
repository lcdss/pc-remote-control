import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { applyPreset } from "./commands";
import { showMessage } from "./messages";
import { openNewPreset, openPreset } from "./preset-editor";
import { monitors, presets, sound } from "./remote";
import type { Preset } from "./types";
import { Key } from "./ui";

function summarize(preset: Preset) {
  const parts = monitors().flatMap(({ id, name }) => {
    const { power, brightness } = preset.monitors[id] ?? {};

    if (power === false) {
      return `${name} off`;
    }

    return brightness === undefined ? [] : `${name} ${brightness}%`;
  });
  const output = sound()?.outputs.find(({ name }) => name === preset.sound.output);

  if (output) {
    parts.push(output.description);
  }

  if (preset.sound.volume !== undefined) {
    parts.push(`volume ${preset.sound.volume}%`);
  }

  return parts.join(", ");
}

async function apply(preset: Preset) {
  if (await applyPreset(preset)) {
    showMessage(`${preset.name} applied`);
  }
}

export function Presets() {
  return (
    <View class="gap-2">
      <View class="flex-row items-center justify-between gap-3">
        <Text role="header" class="font-semibold text-foreground">
          Presets
        </Text>
        <Key icon="add" label="New preset" text="New preset" variant="quiet" class="px-2" onPress={openNewPreset} />
      </View>
      <If when={presets().length > 0} else={<Text class="text-[13px] text-muted-foreground">No presets yet.</Text>}>
        <View class="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-2">
          <Each of={presets()} key={(preset) => preset.id}>
            {(preset) => <PresetRow preset={preset()} />}
          </Each>
        </View>
      </If>
    </View>
  );
}

function PresetRow(props: { preset: Preset }) {
  return (
    <View class="flex-row gap-2">
      <BaseButton
        onPress={() => apply(props.preset)}
        class="min-h-12 flex-1 justify-center gap-0.5 rounded-(--radius) bg-key px-4 py-2.5 transition-transform hover:bg-key-hover active:scale-[0.98] focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        <Text class="truncate font-semibold text-foreground">{props.preset.name}</Text>
        <If when={summarize(props.preset)}>
          {(summary) => <Text class="line-clamp-2 text-[13px] text-muted-foreground">{summary()}</Text>}
        </If>
      </BaseButton>
      <Key
        icon="edit"
        label={`Edit ${props.preset.name}`}
        variant="quiet"
        class="w-12"
        onPress={() => openPreset(props.preset)}
      />
    </View>
  );
}

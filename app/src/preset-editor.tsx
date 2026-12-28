import { signal, Text, View } from "nsh";
import { createPreset, removePreset, replacePreset } from "./commands";
import type { HeldValue } from "./held-value";
import { showMessage } from "./messages";
import { monitors, presets, sound } from "./remote";
import type { Monitor, MonitorChange, Preset, PresetContent, SoundChange } from "./types";
import {
  Button,
  Check,
  Choices,
  closeSheet,
  closeSheetWhen,
  Fader,
  Field,
  ListChoices,
  openSheet,
  SheetActions,
} from "./ui";

const LEAVE = { value: undefined, label: "Leave as is" };
const POWER = [LEAVE, { value: true, label: "On" }, { value: false, label: "Off" }];

interface Draft extends PresetContent {
  /** Unset for a new preset. */
  id?: string;
}

export function openNewPreset() {
  openEditor({ name: "", monitors: currentState(), sound: {} });
}

export function openPreset(preset: Preset) {
  openEditor(preset);
}

function openEditor(draft: Draft) {
  openSheet(draft.id ? "Edit preset" : "New preset", () => <PresetEditor initial={draft} />);
}

function currentState() {
  const changes = monitors().map(({ id, power, brightness, input }): [string, MonitorChange] => [
    id,
    power ? { power, brightness, input: input ?? undefined } : { power },
  ]);

  return Object.fromEntries(changes);
}

/** A monitor the preset turns off, or leaves alone, keeps no other setting. */
function usedChanges(changes: Record<string, MonitorChange>) {
  const used = Object.entries(changes)
    .map(([id, change]): [string, MonitorChange] => [id, change.power === false ? { power: false } : change])
    .filter(([, change]) => Object.values(change).some((value) => value !== undefined));

  return Object.fromEntries(used);
}

/** A slider over the draft. Nothing is sent before saving. */
function createDraftValue(value: () => number, change: (value: number) => void): HeldValue {
  return { value, hold: change, settle: change, commit: async (next) => change(next) };
}

function PresetEditor(props: { initial: Draft }) {
  // The draft starts from the preset and doesn't follow it anymore
  const draft = signal(props.initial);
  const hasNameError = signal(false);
  const { id } = props.initial;

  closeSheetWhen(() => id !== undefined && !presets().some((preset) => preset.id === id));

  const setMonitor = (monitor: string, change: MonitorChange) => {
    const { monitors } = draft();
    draft.set({ ...draft(), monitors: { ...monitors, [monitor]: { ...monitors[monitor], ...change } } });
  };

  const save = async () => {
    const { name, monitors, sound } = draft();
    const content = { name: name.trim(), monitors: usedChanges(monitors), sound };

    if (!content.name) {
      hasNameError.set(true);
      return;
    }

    if (await (id ? replacePreset(id, content) : createPreset(content))) {
      closeSheet();
      showMessage(`${content.name} saved`);
    }
  };

  return (
    <>
      <If when={!id}>
        <Text class="text-muted-foreground">
          Starts from how your monitors are set now. Sound stays as it is unless you set it here.
        </Text>
      </If>
      <Field
        label="Name"
        value={draft().name}
        maxLength={40}
        error={hasNameError() ? "Give the preset a name." : undefined}
        onChange={(name) => {
          hasNameError.set(false);
          draft.set({ ...draft(), name });
        }}
        onSubmit={save}
      />
      <PresetSound
        change={draft().sound}
        onChange={(change) => draft.set({ ...draft(), sound: { ...draft().sound, ...change } })}
      />
      <Each of={monitors()} key={(monitor) => monitor.id}>
        {(monitor) => (
          <PresetMonitor
            monitor={monitor()}
            change={draft().monitors[monitor().id] ?? {}}
            onChange={(change) => setMonitor(monitor().id, change)}
          />
        )}
      </Each>
      <SheetActions>
        <Button label="Save preset" variant="primary" onPress={save} />
        <If when={id}>
          <Button label="Delete preset" variant="quiet" onPress={() => openDelete(draft())} />
        </If>
      </SheetActions>
    </>
  );
}

function PresetSound(props: { change: SoundChange; onChange: (change: SoundChange) => void }) {
  const outputs = () => sound()?.outputs ?? [];
  const isMissing = () => {
    const { output } = props.change;

    return output !== undefined && !outputs().some(({ name }) => name === output);
  };
  const options = () => [
    LEAVE,
    ...outputs().map(({ name, description }) => ({ value: name, label: description })),
    ...(isMissing() ? [{ value: props.change.output, label: "Saved output, not connected" }] : []),
  ];
  const volume = createDraftValue(
    () => props.change.volume ?? 0,
    (volume) => props.onChange({ volume }),
  );

  return (
    <View class="gap-3 border-t border-line pt-6">
      <Text class="font-semibold text-foreground">Sound</Text>
      <If when={outputs().length > 1 || isMissing()}>
        <View class="gap-2">
          <Text class="text-[13px] text-muted-foreground">Output</Text>
          <ListChoices<string | undefined>
            label="Output"
            options={options()}
            value={props.change.output}
            onChange={(output) => props.onChange({ output })}
          />
        </View>
      </If>
      <Check
        label="Set volume"
        isOn={props.change.volume !== undefined}
        onChange={(isOn) => props.onChange({ volume: isOn ? (sound()?.volume ?? 50) : undefined })}
      />
      <If when={props.change.volume !== undefined}>
        <Fader label="Volume" held={volume} />
      </If>
    </View>
  );
}

interface PresetMonitorProps {
  monitor: Monitor;
  change: MonitorChange;
  onChange: (change: MonitorChange) => void;
}

function PresetMonitor(props: PresetMonitorProps) {
  const inputs = () => [LEAVE, ...props.monitor.inputs.map(({ code, name }) => ({ value: code, label: name }))];
  const brightness = createDraftValue(
    () => props.change.brightness ?? 0,
    (brightness) => props.onChange({ brightness }),
  );

  return (
    <View class="gap-3 border-t border-line pt-6">
      <Text class="font-semibold text-foreground">{props.monitor.name}</Text>
      <Choices<boolean | undefined>
        label={`Power of ${props.monitor.name}`}
        options={POWER}
        value={props.change.power}
        onChange={(power) => props.onChange({ power })}
      />
      <If when={props.change.power !== false}>
        <Check
          label="Set brightness"
          isOn={props.change.brightness !== undefined}
          onChange={(isOn) => props.onChange({ brightness: isOn ? props.monitor.brightness : undefined })}
        />
        <If when={props.change.brightness !== undefined}>
          <Fader label="Brightness" icon="brightness-6" held={brightness} />
        </If>
        <If when={props.monitor.input !== null}>
          <View class="gap-2">
            <Text class="text-[13px] text-muted-foreground">Input</Text>
            <Choices<number | undefined>
              label={`Input of ${props.monitor.name}`}
              columns={2}
              options={inputs()}
              value={props.change.input}
              onChange={(input) => props.onChange({ input })}
            />
          </View>
        </If>
      </If>
    </View>
  );
}

function openDelete(draft: Draft) {
  const saved = presets().find(({ id }) => id === draft.id);
  openSheet(`Delete ${saved?.name ?? "preset"}?`, () => <DeletePreset draft={draft} />);
}

function DeletePreset(props: { draft: Draft }) {
  const remove = async () => {
    const { id } = props.draft;

    if (id && (await removePreset(id))) {
      closeSheet();
    }
  };

  return (
    <>
      <Text class="text-muted-foreground">Your monitors and sound stay as they are.</Text>
      <View class="gap-2">
        <Button label="Delete preset" variant="primary" onPress={remove} />
        <Button label="Keep it" onPress={() => openEditor(props.draft)} />
      </View>
    </>
  );
}

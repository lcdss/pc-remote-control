import { createSignal, createStore, For, Show, snapshot, untrack } from "solid-js";
import { createPreset, removePreset, replacePreset } from "../api";
import { remote } from "../events";
import { showMessage } from "../messages";
import type { HeldValue } from "../primitives/create-held-value";
import type { Monitor, MonitorChange, Preset, PresetContent } from "../types";
import { Choice, closeSheet, closeSheetWhen, Fader, openSheet } from "./ui";

interface Draft extends PresetContent {
  /** Unset for a new preset. */
  id?: string;
}

type ChangeDraft = (change: (draft: Draft) => void) => void;

export function openNewPreset() {
  openEditor({ name: "", monitors: currentState(), sound: {} });
}

export function openPreset(preset: Preset) {
  openEditor(structuredClone(snapshot(preset)));
}

function openEditor(draft: Draft) {
  openSheet(draft.id ? "Edit preset" : "New preset", () => <PresetEditor initial={draft} />);
}

function currentState() {
  const changes: Record<string, MonitorChange> = {};

  for (const { id, power, brightness, input } of remote.monitors) {
    changes[id] = power ? { power, brightness, input: input ?? undefined } : { power };
  }

  return changes;
}

/** A monitor the preset turns off, or leaves alone, keeps no other setting. */
function usedChanges(changes: Record<string, MonitorChange>) {
  const used = Object.entries(changes)
    .map(([id, change]) => [id, change.power === false ? { power: false } : change] as const)
    .filter(([, change]) => Object.values(change).some((value) => value !== undefined));

  return Object.fromEntries(used);
}

/** A slider over the draft. Nothing is sent before saving. */
function createDraftValue(value: () => number, onChange: (value: number) => void): HeldValue {
  let latest: number | null = null;

  const change = (next: number) => {
    latest = next;
    onChange(next);
    // By then the draft has it
    queueMicrotask(() => {
      latest = null;
    });
  };

  return {
    value,
    latest: () => latest ?? value(),
    hold: change,
    settle: change,
    commit: async (next) => change(next),
  };
}

function PresetEditor(props: { initial: Draft }) {
  // The draft starts from the preset and doesn't follow it anymore
  const [draft, setDraft] = createStore<Draft>(untrack(() => structuredClone(props.initial)));
  const [hasNameError, setNameError] = createSignal(false);
  const isRemoved = () => draft.id !== undefined && !remote.presets.some(({ id }) => id === draft.id);
  const change: ChangeDraft = (apply) => {
    setDraft((state) => {
      apply(state);
    });
  };

  closeSheetWhen(isRemoved);

  const save = async (event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
    event.preventDefault();
    const { id, name, monitors, sound } = snapshot(draft);
    const content = { name: name.trim(), monitors: usedChanges(monitors), sound };

    if (!content.name) {
      setNameError(true);
      event.currentTarget.querySelector<HTMLInputElement>("#preset-name")?.focus();
      return;
    }

    await (id ? replacePreset(id, content) : createPreset(content));
    closeSheet();
    showMessage(`${content.name} saved`);
  };

  return (
    <form class="form" onSubmit={save}>
      <Show when={!draft.id}>
        <p class="muted">Starts from how your monitors are set now. Sound stays as it is unless you set it here.</p>
      </Show>
      <div class="field">
        <label for="preset-name">Name</label>
        <input
          class="input"
          id="preset-name"
          value={draft.name}
          maxlength={40}
          autocomplete="off"
          aria-invalid={hasNameError() ? "true" : undefined}
          aria-describedby="preset-name-error"
          onInput={(event) => {
            const name = event.currentTarget.value;
            setNameError(false);
            change((draft) => {
              draft.name = name;
            });
          }}
        />
        <p class="error" id="preset-name-error" hidden={!hasNameError()}>
          Give the preset a name.
        </p>
      </div>
      <PresetSound draft={draft} change={change} />
      <For each={remote.monitors}>{(monitor) => <PresetMonitor monitor={monitor} draft={draft} change={change} />}</For>
      <div class="sheet-actions">
        <button type="submit" class="btn btn-primary">
          Save preset
        </button>
        <Show when={draft.id}>
          <button type="button" class="btn btn-quiet" onClick={() => openDelete(snapshot(draft))}>
            Delete preset
          </button>
        </Show>
      </div>
    </form>
  );
}

interface PresetPartProps {
  draft: Draft;
  change: ChangeDraft;
}

function PresetSound(props: PresetPartProps) {
  const outputs = () => remote.sound?.outputs ?? [];
  const isMissing = () => {
    const { output } = props.draft.sound;

    return output !== undefined && !outputs().some(({ name }) => name === output);
  };
  const setVolume = (volume?: number) =>
    props.change(({ sound }) => {
      sound.volume = volume;
    });
  const setOutput = (output?: string) =>
    props.change(({ sound }) => {
      sound.output = output;
    });
  const volume = createDraftValue(() => props.draft.sound.volume ?? 0, setVolume);

  return (
    <fieldset class="preset-monitor">
      <legend class="section-title">Sound</legend>
      <div class="preset-details">
        <Show when={outputs().length > 1 || isMissing()}>
          <fieldset class="field">
            <legend class="small muted">Output</legend>
            <div class="choices list-choices">
              <Choice
                name="preset-output"
                checked={props.draft.sound.output === undefined}
                onChoose={() => setOutput(undefined)}
              >
                Leave as is
              </Choice>
              <For each={outputs()}>
                {(output) => (
                  <Choice
                    name="preset-output"
                    checked={props.draft.sound.output === output.name}
                    onChoose={() => setOutput(output.name)}
                  >
                    {output.description}
                  </Choice>
                )}
              </For>
              <Show when={isMissing()}>
                <Choice name="preset-output" checked onChoose={() => {}}>
                  Saved output, not connected
                </Choice>
              </Show>
            </div>
          </fieldset>
        </Show>
        <label class="check">
          <input
            type="checkbox"
            checked={props.draft.sound.volume !== undefined}
            onChange={(event) => setVolume(event.currentTarget.checked ? (remote.sound?.volume ?? 50) : undefined)}
          />
          <span>Set volume</span>
        </label>
        <Show when={props.draft.sound.volume !== undefined}>
          <Fader label="Volume" held={volume} />
        </Show>
      </div>
    </fieldset>
  );
}

function PresetMonitor(props: PresetPartProps & { monitor: Monitor }) {
  const settings = () => props.draft.monitors[props.monitor.id] ?? {};
  const set = (change: MonitorChange) => {
    const { id } = props.monitor;

    props.change(({ monitors }) => {
      monitors[id] ??= {};
      Object.assign(monitors[id], change);
    });
  };
  const brightness = createDraftValue(
    () => settings().brightness ?? 0,
    (brightness) => set({ brightness }),
  );
  const group = (name: string) => `preset-${name}-${props.monitor.id}`;

  return (
    <fieldset class="preset-monitor">
      <legend class="section-title">{props.monitor.name}</legend>
      <div class="choices choices-3">
        <Choice
          name={group("power")}
          checked={settings().power === undefined}
          onChoose={() => set({ power: undefined })}
        >
          Leave as is
        </Choice>
        <Choice name={group("power")} checked={settings().power === true} onChoose={() => set({ power: true })}>
          On
        </Choice>
        <Choice name={group("power")} checked={settings().power === false} onChoose={() => set({ power: false })}>
          Off
        </Choice>
      </div>
      <Show when={settings().power !== false}>
        <div class="preset-details">
          <label class="check">
            <input
              type="checkbox"
              checked={settings().brightness !== undefined}
              onChange={(event) =>
                set({ brightness: event.currentTarget.checked ? props.monitor.brightness : undefined })
              }
            />
            <span>Set brightness</span>
          </label>
          <Show when={settings().brightness !== undefined}>
            <Fader label="Brightness" icon="brightness-6" held={brightness} />
          </Show>
          <Show when={props.monitor.input !== null}>
            <fieldset class="field">
              <legend class="small muted">Input</legend>
              <div class="choices choices-2">
                <Choice
                  name={group("input")}
                  checked={settings().input === undefined}
                  onChoose={() => set({ input: undefined })}
                >
                  Leave as is
                </Choice>
                <For each={props.monitor.inputs}>
                  {(input) => (
                    <Choice
                      name={group("input")}
                      checked={settings().input === input.code}
                      onChoose={() => set({ input: input.code })}
                    >
                      {input.name}
                    </Choice>
                  )}
                </For>
              </div>
            </fieldset>
          </Show>
        </div>
      </Show>
    </fieldset>
  );
}

function openDelete(draft: Draft) {
  const saved = remote.presets.find(({ id }) => id === draft.id);
  openSheet(`Delete ${saved?.name ?? "preset"}?`, () => <DeletePreset draft={draft} />);
}

function DeletePreset(props: { draft: Draft }) {
  const remove = async () => {
    if (props.draft.id) {
      await removePreset(props.draft.id);
    }

    closeSheet();
  };

  return (
    <>
      <p class="muted">Your monitors and sound stay as they are.</p>
      <div class="sheet-actions">
        <button type="button" class="btn btn-primary" onClick={remove}>
          Delete preset
        </button>
        <button type="button" class="btn" onClick={() => openEditor(props.draft)}>
          Keep it
        </button>
      </div>
    </>
  );
}

import { isHTTPError } from "ky";
import { For, Show } from "solid-js";
import { applyPreset } from "../api";
import { remote } from "../events";
import { showError, showMessage } from "../messages";
import type { Preset } from "../types";
import { openNewPreset, openPreset } from "./preset-editor";
import { Icon } from "./ui";

function summarize({ monitors, sound }: Preset) {
  const parts = remote.monitors.flatMap((monitor) => {
    const { power, brightness } = monitors[monitor.id] ?? {};

    if (power === false) {
      return `${monitor.name} off`;
    }

    return brightness === undefined ? [] : `${monitor.name} ${brightness}%`;
  });
  const output = remote.sound?.outputs.find(({ name }) => name === sound.output);

  if (output) {
    parts.push(output.description);
  }

  if (sound.volume !== undefined) {
    parts.push(`volume ${sound.volume}%`);
  }

  return parts.join(", ");
}

async function apply({ id, name }: Preset) {
  try {
    await applyPreset(id);
  } catch (err) {
    if (!isHTTPError(err) || err.response.status === 401) {
      throw err;
    }

    showError(`Some of ${name} didn't apply`);
    return;
  }

  showMessage(`${name} applied`);
}

export function Presets() {
  return (
    <section class="monitors presets-section">
      <div class="monitors-head">
        <h2 class="section-title">Presets</h2>
        <button type="button" class="key key-quiet" onClick={openNewPreset}>
          <Icon name="add" />
          <span>New preset</span>
        </button>
      </div>
      <Show when={remote.presets.length > 0} fallback={<p class="small muted">No presets yet.</p>}>
        <ul class="presets" aria-label="Presets">
          <For each={remote.presets}>{(preset) => <PresetRow preset={preset} />}</For>
        </ul>
      </Show>
    </section>
  );
}

function PresetRow(props: { preset: Preset }) {
  const summary = () => summarize(props.preset);

  return (
    <li class="preset">
      <button type="button" class="btn" onClick={() => apply(props.preset)}>
        <span class="od-truncate">{props.preset.name}</span>
        <Show when={summary()}>
          <span class="small muted num od-clamp-2">{summary()}</span>
        </Show>
      </button>
      <button
        type="button"
        class="key key-quiet"
        aria-label={`Edit ${props.preset.name}`}
        onClick={() => openPreset(props.preset)}
      >
        <Icon name="edit" />
      </button>
    </li>
  );
}

import { type FormEvent, useState } from "react";
import { createPreset, removePreset, replacePreset } from "../api";
import type { Monitor, MonitorChange, Preset } from "../types";
import { MonitorChangeFields } from "./monitor-change-fields";
import { Button, ConfirmButton } from "./ui";

interface PresetEditorProps {
  /** Left out when creating a preset. */
  preset?: Preset;
  monitors: Monitor[];
  onClose: () => void;
}

export function PresetEditor({ preset, monitors, onClose }: PresetEditorProps) {
  const [name, setName] = useState(preset?.name ?? "");
  const [changes, setChanges] = useState(() => preset?.monitors ?? currentState(monitors));
  const [failed, setFailed] = useState(false);

  const run = async (request: Promise<unknown>) => {
    try {
      await request;
      onClose();
    } catch (err) {
      console.error(err);
      setFailed(true);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();

    const isUsed = (change: MonitorChange) => Object.values(change).some((value) => value !== undefined);
    const used = Object.entries(changes).filter(([, change]) => isUsed(change));
    const content = { name: name.trim(), monitors: Object.fromEntries(used) };

    void run(preset ? replacePreset(preset.id, content) : createPreset(content));
  };

  return (
    <form className="border-light-700 flex flex-col gap-3 rounded-sm border border-solid p-2" onSubmit={onSubmit}>
      <input
        className="px-2 py-3"
        aria-label="Preset name"
        placeholder="Preset name"
        value={name}
        maxLength={40}
        required
        pattern=".*\S.*"
        onChange={(e) => setName(e.target.value)}
      />
      {monitors.map((monitor) => (
        <MonitorChangeFields
          key={monitor.id}
          monitor={monitor}
          change={changes[monitor.id] ?? {}}
          onChange={(change) => setChanges({ ...changes, [monitor.id]: change })}
        />
      ))}
      {failed && <span className="text-rose-200">Could not save the preset</span>}
      <div className="grid grid-cols-2 gap-1">
        <Button type="submit">Save</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
      {preset && (
        <ConfirmButton question={`Delete "${preset.name}"?`} onConfirm={() => run(removePreset(preset.id))}>
          Delete
        </ConfirmButton>
      )}
    </form>
  );
}

function currentState(monitors: Monitor[]) {
  const changes: Record<string, MonitorChange> = {};

  for (const { id, power, brightness, input } of monitors) {
    changes[id] = power ? { power, brightness, input: input ?? undefined } : { power };
  }

  return changes;
}

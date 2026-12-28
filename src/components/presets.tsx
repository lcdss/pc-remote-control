import { useState } from "react";
import { applyPreset } from "../api";
import type { Monitor, Preset } from "../types";
import { PresetEditor } from "./preset-editor";
import { Button, IconButton } from "./ui";

interface PresetsProps {
  presets: Preset[];
  monitors: Monitor[];
}

const NEW = "new";

export function Presets({ presets, monitors }: PresetsProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const onApply = async (id: string) => {
    setFailed(false);

    try {
      await applyPreset(id);
    } catch (err) {
      console.error(err);
      setFailed(true);
    }
  };

  if (editing !== null) {
    return (
      <PresetEditor
        preset={presets.find((preset) => preset.id === editing)}
        monitors={monitors}
        onClose={() => setEditing(null)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {presets.map(({ id, name }) => (
        <div key={id} className="flex items-center gap-1">
          <Button className="grow" onClick={() => onApply(id)}>
            {name}
          </Button>
          <IconButton
            title={`Edit ${name}`}
            size="h-6 w-6"
            icon="i-material-symbols:edit-rounded"
            onClick={() => setEditing(id)}
          />
        </div>
      ))}
      {failed && <span className="text-rose-200">Some monitors didn't change</span>}
      <Button onClick={() => setEditing(NEW)}>New preset</Button>
    </div>
  );
}

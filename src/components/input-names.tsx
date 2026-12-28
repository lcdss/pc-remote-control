import type { FormEvent } from "react";
import { renameInput } from "../api";
import type { Monitor } from "../types";
import { Button } from "./ui";

interface InputNamesProps {
  monitor: Monitor;
  onClose: () => void;
}

export function InputNames({ monitor, onClose }: InputNamesProps) {
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const form = new FormData(event.currentTarget);
    const nameOf = (code: number) => String(form.get(String(code))).trim();
    const renamed = monitor.inputs.filter(({ code, name }) => nameOf(code) !== name);

    await Promise.all(renamed.map(({ code }) => renameInput(monitor.id, code, nameOf(code))));
    onClose();
  };

  return (
    <form className="flex flex-col gap-2" onSubmit={onSubmit}>
      <span>Input names. Leave one empty to go back to the monitor's own name.</span>
      {monitor.inputs.map(({ code, name }) => (
        <input
          key={code}
          name={String(code)}
          className="px-2 py-3"
          aria-label={`Name for ${name}`}
          defaultValue={name}
          maxLength={40}
        />
      ))}
      <div className="grid grid-cols-2 gap-1">
        <Button type="submit">Save</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}

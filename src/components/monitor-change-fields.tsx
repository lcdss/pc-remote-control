import type { Monitor, MonitorChange } from "../types";
import { BrightnessControl } from "./ui";

interface MonitorChangeFieldsProps {
  monitor: Monitor;
  change: MonitorChange;
  onChange: (change: MonitorChange) => void;
}

const LEAVE = "";

export function MonitorChangeFields({ monitor, change, onChange }: MonitorChangeFieldsProps) {
  const { power, brightness, input } = change;

  const onPowerChange = (choice: string) => {
    if (choice === "off") {
      onChange({ power: false });
      return;
    }

    onChange({ ...change, power: choice === "on" ? true : undefined });
  };

  const onInputChange = (choice: string) => {
    onChange({ ...change, input: choice === LEAVE ? undefined : Number(choice) });
  };

  return (
    <fieldset className="flex flex-col gap-2 rounded-sm border border-solid border-rose-700">
      <legend>{monitor.name}</legend>
      <select
        className="px-2 py-3"
        aria-label={`Power for ${monitor.name}`}
        value={powerChoice(power)}
        onChange={(e) => onPowerChange(e.target.value)}
      >
        <option value={LEAVE}>Power: leave as is</option>
        <option value="on">Turn on</option>
        <option value="off">Turn off</option>
      </select>
      {power !== false && (
        <>
          <label>
            <input
              type="checkbox"
              checked={brightness !== undefined}
              onChange={(e) => onChange({ ...change, brightness: e.target.checked ? monitor.brightness : undefined })}
            />{" "}
            Set brightness
          </label>
          {brightness !== undefined && (
            <BrightnessControl
              value={brightness}
              onChange={async (brightness) => onChange({ ...change, brightness })}
            />
          )}
          {monitor.input !== null && (
            <select
              className="px-2 py-3"
              aria-label={`Input for ${monitor.name}`}
              value={input ?? LEAVE}
              onChange={(e) => onInputChange(e.target.value)}
            >
              <option value={LEAVE}>Input: leave as is</option>
              {monitor.inputs.map(({ code, name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </>
      )}
    </fieldset>
  );
}

function powerChoice(power?: boolean) {
  if (power === undefined) {
    return LEAVE;
  }

  return power ? "on" : "off";
}

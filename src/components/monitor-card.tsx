import { useState } from "react";
import { changeMonitor } from "../api";
import { isLocal } from "../connection";
import type { Monitor } from "../types";
import { InputNames } from "./input-names";
import { BrightnessControl, Button, ConfirmButton, IconButton } from "./ui";

interface MonitorCardProps {
  monitor: Monitor;
  isLastOn: boolean;
}

export function MonitorCard({ monitor, isLastOn }: MonitorCardProps) {
  const { id, name, brightness, power, input, inputs } = monitor;
  const [renaming, setRenaming] = useState(false);
  const turnOff = () => changeMonitor(id, { power: false });

  return (
    <div className="flex flex-col gap-2 rounded-sm border border-solid border-rose-700 p-2">
      <div className="flex items-center justify-between">
        <h6 className="m-0">{name}</h6>
        {power && input !== null && (
          <IconButton
            title="Rename inputs"
            size="h-5 w-5"
            icon="i-material-symbols:edit-rounded"
            onClick={() => setRenaming(!renaming)}
          />
        )}
      </div>
      {power && (
        <>
          <BrightnessControl value={brightness} onChange={(brightness) => changeMonitor(id, { brightness })} />
          {renaming && <InputNames monitor={monitor} onClose={() => setRenaming(false)} />}
          {input !== null && !renaming && (
            <div className="flex flex-wrap gap-1">
              {inputs.map(({ code, name }) => (
                <Button
                  key={code}
                  className="grow"
                  active={code === input}
                  onClick={() => changeMonitor(id, { input: code })}
                >
                  {name}
                </Button>
              ))}
            </div>
          )}
          {isLocal && isLastOn ? (
            <ConfirmButton
              question="No monitor will be on. To turn one on again, use your phone or the monitor's own button."
              onConfirm={turnOff}
            >
              Turn off
            </ConfirmButton>
          ) : (
            <Button onClick={turnOff}>Turn off</Button>
          )}
        </>
      )}
      {!power && <Button onClick={() => changeMonitor(id, { power: true })}>Turn on</Button>}
    </div>
  );
}

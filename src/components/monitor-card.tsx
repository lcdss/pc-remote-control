import { changeMonitor } from "../api";
import { isLocal } from "../connection";
import type { Monitor } from "../types";
import { BrightnessControl, Button, ConfirmButton } from "./ui";

interface MonitorCardProps {
  monitor: Monitor;
  isLastOn: boolean;
}

export function MonitorCard({ monitor, isLastOn }: MonitorCardProps) {
  const { id, name, brightness, power, input, inputs } = monitor;
  const turnOff = () => changeMonitor(id, { power: false });

  return (
    <div className="flex flex-col gap-2 rounded-sm border border-solid border-rose-700 p-2">
      <h6 className="m-0">{name}</h6>
      {power && (
        <>
          <BrightnessControl value={brightness} onChange={(brightness) => changeMonitor(id, { brightness })} />
          {input !== null && (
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

import { changeMonitor } from "../api";
import type { Monitor } from "../types";
import { MonitorCard } from "./monitor-card";
import { BrightnessControl } from "./ui";

export function Monitors({ monitors }: { monitors: Monitor[] }) {
  const monitorsOn = monitors.filter((monitor) => monitor.power);

  return (
    <div className="flex flex-col gap-2">
      {monitorsOn.length > 1 && <AllMonitors monitors={monitorsOn} />}
      {monitors.map((monitor) => (
        <MonitorCard key={monitor.id} monitor={monitor} isLastOn={monitorsOn.length === 1} />
      ))}
    </div>
  );
}

function AllMonitors({ monitors }: { monitors: Monitor[] }) {
  const total = monitors.reduce((sum, monitor) => sum + monitor.brightness, 0);
  const average = Math.round(total / monitors.length);

  const onChange = (value: number) => {
    const difference = value - average;
    const changes = monitors.map(({ id, brightness }) =>
      changeMonitor(id, { brightness: clamp(brightness + difference) }),
    );

    return Promise.all(changes);
  };

  return (
    <div className="p-2">
      <h6 className="m-0">All</h6>
      <BrightnessControl value={average} onChange={onChange} />
    </div>
  );
}

function clamp(brightness: number) {
  return Math.min(Math.max(brightness, 0), 100);
}

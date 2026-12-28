import { useState } from "react";
import { cancelSystemAction, executeAfterTrack, executeSystemAction } from "../api";
import type { PlayerInfo, SystemAction, SystemSchedule } from "../types";
import { Button } from "./ui";

interface ScheduleProps {
  schedules: SystemSchedule[];
  players: PlayerInfo[];
}

export function Schedule({ schedules, players }: ScheduleProps) {
  if (schedules.length === 0) {
    return <NewSchedule players={players} />;
  }

  return (
    <div>
      {schedules.map((schedule) => (
        <div key={schedule.action} className="flex items-center justify-between">
          <div>
            System scheduled to <Highlight>{schedule.action}</Highlight>
            {schedule.date && (
              <>
                {" "}
                at <Highlight>{new Date(schedule.date).toLocaleString()}</Highlight>
              </>
            )}
            {schedule.track && (
              <>
                {" "}
                1 minute after <Highlight>{schedule.track}</Highlight> ends
              </>
            )}
          </div>
          <Button onClick={() => cancelSystemAction({ action: schedule.action })}>Cancel</Button>
        </div>
      ))}
    </div>
  );
}

function Highlight({ children }: { children: string }) {
  return <span className="font-bold text-rose-200">{children}</span>;
}

const AFTER_DELAY = "";

function NewSchedule({ players }: { players: PlayerInfo[] }) {
  const [delay, setDelay] = useState(1);
  const [chosen, setChosen] = useState(AFTER_DELAY);
  const withEnd = players.filter(({ title, length, position }) => title && length && position !== undefined);
  const player = withEnd.find(({ name }) => name === chosen);

  const execute = (action: SystemAction) =>
    player ? executeAfterTrack({ action, player: player.name }) : executeSystemAction({ action, delay });

  return (
    <div className="flex flex-col gap-2 p-2">
      {withEnd.length > 0 && (
        <select
          className="w-full px-2 py-3"
          aria-label="When"
          value={player?.name ?? AFTER_DELAY}
          onChange={(e) => setChosen(e.target.value)}
        >
          <option value={AFTER_DELAY}>After a delay</option>
          {withEnd.map(({ name, title }) => (
            <option key={name} value={name}>
              When "{title}" ends
            </option>
          ))}
        </select>
      )}
      {!player && (
        <div>
          <label htmlFor="delay">Delay (minutes):</label>
          <input
            id="delay"
            className="ml-2 w-16 px-2 py-3"
            type="number"
            name="delay"
            value={Number.isNaN(delay) ? "" : delay}
            min={0}
            onChange={(e) => setDelay(e.target.valueAsNumber)}
          />
        </div>
      )}
      <div className="grid grid-cols-3 gap-1">
        <Button onClick={() => execute("poweroff")}>Power off</Button>
        <Button onClick={() => execute("reboot")}>Reboot</Button>
        <Button onClick={() => execute("suspend")}>Suspend</Button>
      </div>
    </div>
  );
}

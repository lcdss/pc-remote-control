import { useEffect, useState } from "react";
import type { PlayerInfo, SystemAction, SystemSchedule } from "../types";
import { PlayerControl } from "./player-control";
import { Button } from "./ui";

export function App() {
  const [players, setPlayers] = useState<PlayerInfo[]>([]);
  const [schedules, setSchedules] = useState<SystemSchedule[]>([]);
  const [delay, setDelay] = useState(1);

  useEffect(() => {
    const id = setInterval(async () => {
      setPlayers(await (await fetch("http://localhost:1111/media-player")).json());
    }, 1000);

    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const id = setInterval(async () => {
      const data = (await (await fetch("http://localhost:1111/system/schedules")).json()) as SystemSchedule[];

      setSchedules(data.map((item) => ({ ...item, date: new Date(item.date).toLocaleString() })));
    }, 1000);

    return () => clearInterval(id);
  }, []);

  async function executeSystemAction(action: SystemAction) {
    await fetch(`http://localhost:1111/system/${action}`, {
      method: "post",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delay }),
    });
  }

  async function cancelSystemAction(action: SystemAction) {
    await fetch(`http://localhost:1111/system/${action}/cancel`);
  }

  return (
    <div className="p-2 text-white">
      <h2 className="m-0 mb-2">System</h2>
      <div className="mb-5 border-1 border-light-700 border-solid p-2">
        {schedules.length > 0 ? (
          <div>
            {schedules.map((schedule) => (
              <div key={schedule.action} className="flex items-center justify-between">
                <div>
                  System scheduled to <span className="font-bold text-rose-200">{schedule.action}</span>
                  {schedule.action === "suspend" ? (
                    ""
                  ) : (
                    <>
                      <span> at </span>
                      <span className="font-bold text-rose-200">{schedule.date}</span>
                    </>
                  )}
                </div>
                <Button type="button" onClick={() => cancelSystemAction(schedule.action)}>
                  Cancel
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-5 items-center gap-1 p-2">
            <fieldset className="col-span-2 border-none">
              <label>Delay (minutes):</label>
              <input
                className="ml-2 w-16 px-2 py-3"
                type="number"
                name="delay"
                defaultValue={1}
                onChange={(e) => setDelay(e.target.valueAsNumber)}
              />
            </fieldset>
            <Button onClick={() => executeSystemAction("poweroff")}>Power off</Button>
            <Button onClick={() => executeSystemAction("reboot")}>Reboot</Button>
            <Button onClick={() => executeSystemAction("suspend")}>Suspend</Button>
          </div>
        )}
      </div>
      <h2 className="m-0 mb-2">Players</h2>
      <div className="border-1 border-light-700 border-solid p-2">
        <div className="grid grid-cols-1 gap-y-2">
          {players.map((player) => (
            <PlayerControl key={player.name} info={player} />
          ))}
        </div>
      </div>
    </div>
  );
}

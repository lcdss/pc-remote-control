import { useEffect, useState } from "react";
import { cancelSystemAction, executeSystemAction, listSchedules } from "../api";
import type { SystemSchedule } from "../types";
import { Button } from "./ui";

export function Schedule() {
  const [schedules, setSchedules] = useState<SystemSchedule[]>([]);
  const [delay, setDelay] = useState(1);

  useEffect(() => {
    const id = setInterval(() => {
      listSchedules()
        .then((data) => {
          setSchedules(data);
        })
        .catch(() => {
          setSchedules([]);
        });
    }, 250);

    return () => clearInterval(id);
  }, []);

  return schedules.length > 0 ? (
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
          <Button type="button" onClick={async () => await cancelSystemAction({ action: schedule.action })}>
            Cancel
          </Button>
        </div>
      ))}
    </div>
  ) : (
    <div className="grid grid-cols-5 items-center gap-1 p-2">
      <fieldset className="col-span-2 border-none">
        <label htmlFor="delay">Delay (minutes):</label>
        <input
          id="delay"
          className="ml-2 w-16 px-2 py-3"
          type="number"
          name="delay"
          defaultValue={1}
          onChange={(e) => setDelay(e.target.valueAsNumber)}
        />
      </fieldset>
      <Button onClick={async () => await executeSystemAction({ action: "poweroff", delay })}>Power off</Button>
      <Button onClick={async () => await executeSystemAction({ action: "reboot", delay })}>Reboot</Button>
      <Button onClick={async () => await executeSystemAction({ action: "suspend", delay })}>Suspend</Button>
    </div>
  );
}

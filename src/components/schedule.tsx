import { useState } from "react";
import useSWRImmutable from "swr/immutable";
import { cancelSystemAction, executeSystemAction, listSchedules } from "../api";
import { Button } from "./ui";

export function Schedule() {
  const [delay, setDelay] = useState(1);
  const { data, error, isLoading } = useSWRImmutable("/system/schedules", listSchedules, {
    refreshInterval: 500,
    dedupingInterval: 500,
    errorRetryInterval: 500,
  });

  if (isLoading) {
    return <div className="p-2 text-white">Loading schedules...</div>;
  }

  if (error) {
    return <div className="p-2 text-white">Error: could not get system schedules</div>;
  }

  return data && data.length > 0 ? (
    <div>
      {data.map((schedule) => (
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
          min={0}
          onChange={(e) => setDelay(e.target.valueAsNumber)}
        />
      </fieldset>
      <Button onClick={async () => await executeSystemAction({ action: "poweroff", delay })}>Power off</Button>
      <Button onClick={async () => await executeSystemAction({ action: "reboot", delay })}>Reboot</Button>
      <Button onClick={async () => await executeSystemAction({ action: "suspend", delay })}>Suspend</Button>
    </div>
  );
}

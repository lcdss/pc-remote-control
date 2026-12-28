import { Show } from "solid-js";
import { cancelSystemAction } from "../api";
import { remote } from "../events";
import { showMessage } from "../messages";
import { POWER, scheduledTime } from "../power";
import { createNow } from "../primitives/create-now";
import { createPosition } from "../primitives/create-position";
import type { PlayerInfo, SystemSchedule } from "../types";
import { clockTime, secondsLeft, secondsToTime } from "../utils";
import { Icon } from "./ui";

export async function cancelSchedule({ action }: SystemSchedule) {
  await cancelSystemAction({ action });
  showMessage(`${POWER[action].label} canceled`);
}

export function ScheduleText(props: { schedule: SystemSchedule }) {
  const player = () => remote.players.find(({ name }) => name === props.schedule.player);

  return (
    <Show when={props.schedule.track} fallback={<ScheduleTime schedule={props.schedule} />}>
      {(track) => (
        <>
          1 min after {track()} ends
          <Show when={player()}>{(player) => <TimeLeft player={player()} />}</Show>
        </>
      )}
    </Show>
  );
}

function ScheduleTime(props: { schedule: SystemSchedule }) {
  const now = createNow();
  const text = () => {
    const time = scheduledTime(props.schedule);

    if (time === null) {
      return "";
    }

    const minutes = Math.ceil((time - now()) / 60_000);

    return `At ${clockTime(time)}, ${minutes <= 1 ? "in less than a minute" : `in ${minutes} min`}`;
  };

  return <>{text()}</>;
}

function TimeLeft(props: { player: PlayerInfo }) {
  const position = createPosition(() => props.player);
  const text = () => {
    const { status } = props.player;

    return status === "playing" ? `${secondsToTime(secondsLeft(props.player, position()))} left` : status;
  };

  return <>, {text()}</>;
}

export function PendingSchedule() {
  return (
    <Show when={remote.schedules[0]}>
      {(schedule) => (
        <div class="pending">
          <Icon name={POWER[schedule().action].icon} />
          <div>
            <b>{POWER[schedule().action].label} scheduled</b>
            <span class="small num">
              <ScheduleText schedule={schedule()} />
            </span>
          </div>
          <button type="button" class="btn btn-fit" onClick={() => cancelSchedule(schedule())}>
            Cancel
          </button>
        </div>
      )}
    </Show>
  );
}

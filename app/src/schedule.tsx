import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { cancelPower } from "./commands";
import { showMessage } from "./messages";
import { POWER } from "./power";
import { players, schedules } from "./remote";
import { clockTime, createNow, createPosition, secondsLeft, secondsToTime } from "./time";
import type { Player, Schedule } from "./types";
import { Icon } from "./ui";

const MINUTE = 60_000;

/** The PC keeps one at a time. */
export const schedule = () => schedules()[0];

export async function cancelSchedule({ action }: Schedule) {
  if (await cancelPower()) {
    showMessage(`${POWER[action].label} canceled`);
  }
}

/** Counts down, so call it where the text shows. */
export function createScheduleText(schedule: () => Schedule) {
  const now = createNow();
  const player = () => players().find(({ name }) => name === schedule().player);
  const position = createPosition(player);

  return () => {
    const { date, track } = schedule();

    if (track !== undefined) {
      return `1 min after ${track} ends${describeProgress(player(), position())}`;
    }

    return date === undefined ? "" : `At ${clockTime(date)}, ${describeWait(date - now())}`;
  };
}

function describeWait(milliseconds: number) {
  const minutes = Math.ceil(milliseconds / MINUTE);

  return minutes <= 1 ? "in less than a minute" : `in ${minutes} min`;
}

function describeProgress(player: Player | undefined, position: number) {
  if (!player) {
    return "";
  }

  return player.status === "playing" ? `, ${secondsToTime(secondsLeft(player, position))} left` : `, ${player.status}`;
}

export function PendingSchedule() {
  return <If when={schedule()}>{(schedule) => <Banner schedule={schedule()} />}</If>;
}

function Banner(props: { schedule: Schedule }) {
  const text = createScheduleText(() => props.schedule);

  return (
    <View class="flex-row items-center gap-3 rounded-(--radius) bg-blush py-3 pr-3 pl-4">
      <Icon name={POWER[props.schedule.action].icon} size={24} color="ink" />
      <View class="flex-1">
        <Text class="font-semibold text-ink">{POWER[props.schedule.action].label} scheduled</Text>
        <Text class="text-[13px] leading-[1.4] text-ink">{text()}</Text>
      </View>
      <BaseButton
        onPress={() => cancelSchedule(props.schedule)}
        class="min-h-11 items-center justify-center rounded-(--radius) bg-ink px-4 hover:bg-[#38383a] focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        <Text class="font-semibold text-paper">Cancel</Text>
      </BaseButton>
    </View>
  );
}

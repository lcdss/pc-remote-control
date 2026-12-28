import { signal, Text, View } from "nsh";
import { lock, runAfterTrack, runPower } from "./commands";
import { isLocal } from "./connection";
import { showMessage } from "./messages";
import { titleOf } from "./player";
import { POWER, POWER_ACTIONS } from "./power";
import { players } from "./remote";
import { cancelSchedule, createScheduleText, schedule } from "./schedule";
import { secondsLeft } from "./time";
import type { Player, Schedule, SystemAction } from "./types";
import { Button, Choices, closeSheet, Field, ListChoices, openSheet, SheetActions } from "./ui";

type When = number | "now" | "custom" | "media";

const WHEN: { value: When; label: string }[] = [
  { value: "now", label: "Now" },
  { value: 15, label: "15 min" },
  { value: 30, label: "30 min" },
  { value: 60, label: "60 min" },
  { value: "custom", label: "Custom" },
  { value: "media", label: "After media" },
];

const ACTIONS = POWER_ACTIONS.map((action) => ({
  value: action,
  label: POWER[action].label,
  icon: POWER[action].icon,
}));

export async function lockPc() {
  closeSheet();

  if (await lock()) {
    showMessage("PC locked");
  }
}

/** Without an action, the sheet asks for it. */
export function openPower(action?: SystemAction) {
  const pending = schedule();
  const title = action ? POWER[action].label : "Power";

  openSheet(pending ? `${POWER[pending.action].label} scheduled` : title, () => <PowerSheet action={action} />);
}

function PowerSheet(props: { action?: SystemAction }) {
  return (
    <If when={schedule()} else={<PowerForm action={props.action} />}>
      {(schedule) => <Scheduled schedule={schedule()} />}
    </If>
  );
}

function Scheduled(props: { schedule: Schedule }) {
  const text = createScheduleText(() => props.schedule);

  const cancel = () => {
    closeSheet();
    void cancelSchedule(props.schedule);
  };

  return (
    <>
      <Text class="text-foreground">{text()}. Cancel it to choose something else.</Text>
      <View class="gap-2">
        <Button label="Cancel it" variant="primary" onPress={cancel} />
        <If when={isLocal}>
          <Button label="Lock now" icon="lock" onPress={lockPc} />
        </If>
      </View>
    </>
  );
}

function isWholeMinutes(value: string) {
  return /^\d+$/.test(value) && Number(value) >= 1;
}

/** Players that report an end to wait for. */
function waitablePlayers() {
  return players().filter(
    ({ status, title, length, position }) => status !== "stopped" && title && length && position !== undefined,
  );
}

function PowerForm(props: { action?: SystemAction }) {
  const picked = signal<SystemAction | undefined>(props.action);
  const when = signal<When>("now");
  const minutes = signal("");
  const hasMinutesError = signal(false);
  const pickedPlayer = signal<string | null>(null);

  const player = () => {
    const waitable = waitablePlayers();
    const playing = waitable.find(({ status }) => status === "playing");

    return waitable.find(({ name }) => name === pickedPlayer()) ?? playing ?? waitable[0];
  };
  const canSubmit = () => picked() !== undefined && (when() !== "media" || player() !== undefined);

  const submitText = () => {
    const action = picked();

    return action ? `${POWER[action].label} ${describeWhen(when(), minutes())}` : "Choose an action";
  };

  const submit = () => {
    const action = picked();
    const chosen = when();

    if (!action || !canSubmit()) {
      return;
    }

    if (chosen === "custom" && !isWholeMinutes(minutes())) {
      hasMinutesError.set(true);
      return;
    }

    closeSheet();

    if (chosen === "media") {
      void runAfterTrack(action, player()?.name ?? "");
    } else {
      void runPower(action, toDelay(chosen, minutes()));
    }
  };

  return (
    <>
      <If when={isLocal}>
        <Button label="Lock now" icon="lock" onPress={lockPc} />
      </If>
      <If when={!props.action}>
        <Choices<SystemAction | undefined> label="Action" options={ACTIONS} value={picked()} onChange={picked.set} />
      </If>
      <View class="gap-2">
        <Text class="font-semibold text-foreground">When</Text>
        <Choices<When> label="When" columns={3} options={WHEN} value={when()} onChange={when.set} />
      </View>
      <If when={when() === "media"}>
        <MediaChoices chosen={player()} onChoose={pickedPlayer.set} />
      </If>
      <If when={when() === "custom"}>
        <Field
          label="Minutes from now"
          value={minutes()}
          keyboard="number-pad"
          maxLength={4}
          error={hasMinutesError() ? "Enter whole minutes, 1 or more." : undefined}
          onChange={(text) => {
            minutes.set(text);
            hasMinutesError.set(false);
          }}
          onSubmit={submit}
        />
      </If>
      <SheetActions>
        <Button label={submitText()} variant="primary" isDisabled={!canSubmit()} onPress={submit} />
      </SheetActions>
    </>
  );
}

function toDelay(when: number | "now" | "custom", minutes: string) {
  if (when === "now") {
    return 0;
  }

  return when === "custom" ? Number(minutes) : when;
}

function describeWhen(when: When, minutes: string) {
  switch (when) {
    case "now":
      return "now";
    case "media":
      return "after it ends";
    case "custom":
      return isWholeMinutes(minutes) ? `in ${Number(minutes)} min` : "later";
    default:
      return `in ${when} min`;
  }
}

function MediaChoices(props: { chosen: Player | undefined; onChoose: (name: string) => void }) {
  const minutesLeft = (player: Player) => Math.ceil(secondsLeft(player, player.position ?? 0) / 60);
  const options = () =>
    waitablePlayers().map((player) => ({
      value: player.name,
      label: titleOf(player),
      detail: `${player.id}, ${player.status}, ${minutesLeft(player)} min left`,
    }));

  return (
    <If
      when={props.chosen}
      else={<Text class="text-muted-foreground">Nothing is playing. Start something on the PC first.</Text>}
    >
      {(chosen) => (
        <View class="gap-2">
          <Text class="font-semibold text-foreground">Wait for</Text>
          <ListChoices label="Wait for" options={options()} value={chosen().name} onChange={props.onChoose} />
          <Text class="text-[13px] text-muted-foreground">Once it ends, you have 1 minute to cancel.</Text>
        </View>
      )}
    </If>
  );
}

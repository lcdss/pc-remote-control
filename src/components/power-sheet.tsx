import { createSignal, For, Show } from "solid-js";
import { executeAfterTrack, executeSystemAction, lockPc } from "../api";
import { isLocal } from "../connection";
import { remote } from "../events";
import { showMessage } from "../messages";
import { POWER, POWER_ACTIONS, runNow } from "../power";
import type { PlayerInfo, SystemAction } from "../types";
import { secondsLeft } from "../utils";
import { playerTitle } from "./player";
import { cancelSchedule, ScheduleText } from "./schedule";
import { Choice, closeSheet, Icon, openSheet } from "./ui";

const DELAYS = [15, 30, 60];

type When = number | "now" | "custom" | "media";

export async function lock() {
  closeSheet();
  await lockPc();
  showMessage("PC locked");
}

/** Without an action, the sheet asks for it. */
export function openPower(action?: SystemAction) {
  const schedule = remote.schedules[0];
  const title = action ? POWER[action].label : "Power";

  openSheet(schedule ? `${POWER[schedule.action].label} scheduled` : title, () => <PowerSheet action={action} />);
}

function LockButton() {
  return (
    <button type="button" class="btn" onClick={lock}>
      <Icon name="lock" />
      Lock now
    </button>
  );
}

function PowerSheet(props: { action?: SystemAction }) {
  return (
    <Show when={remote.schedules[0]} fallback={<PowerForm action={props.action} />}>
      {(schedule) => (
        <>
          <p>
            <ScheduleText schedule={schedule()} />. Cancel it to choose something else.
          </p>
          <div class="sheet-actions">
            <button
              type="button"
              class="btn btn-primary"
              onClick={() => {
                closeSheet();

                return cancelSchedule(schedule());
              }}
            >
              Cancel it
            </button>
            <Show when={isLocal}>
              <LockButton />
            </Show>
          </div>
        </>
      )}
    </Show>
  );
}

function isWholeMinutes(value: string) {
  return /^\d+$/.test(value) && Number(value) >= 1;
}

/** Players that report an end to wait for. */
function waitablePlayers() {
  return remote.players.filter(
    ({ status, title, length, position }) => status !== "stopped" && title && length && position !== undefined,
  );
}

function PowerForm(props: { action?: SystemAction }) {
  const [picked, setPicked] = createSignal<SystemAction | undefined>(() => props.action);
  const [when, setWhen] = createSignal<When>("now");
  const [minutes, setMinutes] = createSignal("");
  const [hasMinutesError, setMinutesError] = createSignal(false);
  const [pickedPlayer, setPickedPlayer] = createSignal<string | null>(null);

  const player = () => {
    const players = waitablePlayers();
    const playing = players.find(({ status }) => status === "playing");

    return players.find(({ name }) => name === pickedPlayer()) ?? playing ?? players[0];
  };
  const canSubmit = () => picked() !== undefined && (when() !== "media" || player() !== undefined);

  const submitText = () => {
    const action = picked();

    if (!action) {
      return "Choose an action";
    }

    return `${POWER[action].label} ${describeWhen(when(), minutes())}`;
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const action = picked();
    const chosen = when();

    if (!action || !canSubmit()) {
      return;
    }

    if (chosen === "custom" && !isWholeMinutes(minutes())) {
      setMinutesError(true);
      return;
    }

    closeSheet();

    if (chosen === "now") {
      await runNow(action);
    } else if (chosen === "media") {
      await executeAfterTrack({ action, player: player()?.name ?? "" });
    } else {
      await executeSystemAction({ action, delay: chosen === "custom" ? Number(minutes()) : chosen });
    }
  };

  return (
    <>
      <Show when={isLocal}>
        <LockButton />
      </Show>
      <form class="form" onSubmit={submit} novalidate>
        <Show when={!props.action}>
          <fieldset>
            <legend class="visually-hidden">Action</legend>
            <div class="choices choices-3 choice-lg">
              <For each={POWER_ACTIONS}>
                {(action) => (
                  <Choice name="power" checked={picked() === action} onChoose={() => setPicked(action)}>
                    <Icon name={POWER[action].icon} />
                    {POWER[action].label}
                  </Choice>
                )}
              </For>
            </div>
          </fieldset>
        </Show>
        <fieldset class="field">
          <legend class="section-title">When</legend>
          <div class="choices choices-3">
            <Choice name="when" checked={when() === "now"} onChoose={() => setWhen("now")}>
              Now
            </Choice>
            <For each={DELAYS}>
              {(delay) => (
                <Choice name="when" checked={when() === delay} onChoose={() => setWhen(delay)}>
                  {delay} min
                </Choice>
              )}
            </For>
            <Choice name="when" checked={when() === "custom"} onChoose={() => setWhen("custom")}>
              Custom
            </Choice>
            <Choice name="when" checked={when() === "media"} onChoose={() => setWhen("media")}>
              After media
            </Choice>
          </div>
        </fieldset>
        <Show when={when() === "media"}>
          <MediaChoices chosen={player()} onChoose={setPickedPlayer} />
        </Show>
        <Show when={when() === "custom"}>
          <div class="field">
            <label for="minutes">Minutes from now</label>
            <input
              class="input"
              id="minutes"
              inputmode="numeric"
              autocomplete="off"
              maxlength={4}
              value={minutes()}
              aria-invalid={hasMinutesError() ? "true" : undefined}
              aria-describedby="minutes-error"
              onInput={(event) => {
                setMinutes(event.currentTarget.value);
                setMinutesError(false);
              }}
            />
            <p class="error" id="minutes-error" hidden={!hasMinutesError()}>
              Enter whole minutes, 1 or more.
            </p>
          </div>
        </Show>
        <button type="submit" class="btn btn-primary" disabled={!canSubmit()}>
          {submitText()}
        </button>
      </form>
    </>
  );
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

function MediaChoices(props: { chosen: PlayerInfo | undefined; onChoose: (name: string) => void }) {
  const minutesLeft = (player: PlayerInfo) => Math.ceil(secondsLeft(player, player.position ?? 0) / 60);

  return (
    <Show when={props.chosen} fallback={<p class="muted">Nothing is playing. Start something on the PC first.</p>}>
      <div>
        <fieldset>
          <legend class="section-title">Wait for</legend>
          <div class="choices media-choices list-choices">
            <For each={waitablePlayers()}>
              {(player) => (
                <Choice
                  name="media"
                  checked={player.name === props.chosen?.name}
                  onChoose={() => props.onChoose(player.name)}
                >
                  <b>{playerTitle(player)}</b>
                  <small>
                    {player.id}, {player.status}, {minutesLeft(player)} min left
                  </small>
                </Choice>
              )}
            </For>
          </div>
        </fieldset>
        <p class="small muted media-note">Once it ends, you have 1 minute to cancel.</p>
      </div>
    </Show>
  );
}

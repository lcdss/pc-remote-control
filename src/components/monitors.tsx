import { For, Show } from "solid-js";
import { changeMonitor, renameInput } from "../api";
import { isLocal } from "../connection";
import { remote } from "../events";
import { createAllBrightness, createMonitorBrightness, monitorsOn } from "../primitives/create-brightness";
import type { Monitor } from "../types";
import { Choice, closeSheet, closeSheetWhen, Fader, Icon, openSheet } from "./ui";

function findMonitor(id: string) {
  return remote.monitors.find((monitor) => monitor.id === id);
}

export function AllBrightness(props: { title?: string; hasKeys?: boolean }) {
  const held = createAllBrightness();

  return (
    <Fader
      label="Brightness"
      icon="brightness-6"
      held={held}
      title={props.title && <h2 class="section-title">{props.title}</h2>}
      hasKeys={props.hasKeys}
    />
  );
}

function describeState({ power, input, inputs, brightness }: Monitor) {
  if (!power) {
    return "Off";
  }

  const active = inputs.find(({ code }) => code === input);

  return active ? `${active.name}, ${brightness}%` : `${brightness}%`;
}

export function MonitorList() {
  return (
    <ul class="monitor-list">
      <For each={remote.monitors}>
        {(monitor) => (
          <li class="row-with-key">
            <button type="button" class="player-row" onClick={() => openMonitor(monitor)}>
              <span class="od-field">
                <b class="od-truncate">{monitor.name}</b>
                <span class="small muted num od-truncate">{describeState(monitor)}</span>
              </span>
            </button>
            <button
              type="button"
              class={["key", "key-quiet", "row-key", { "is-on": monitor.power }]}
              aria-label={`Turn ${monitor.power ? "off" : "on"} ${monitor.name}`}
              onClick={() => togglePower(monitor)}
            >
              <Icon name="power-settings-new" />
            </button>
          </li>
        )}
      </For>
    </ul>
  );
}

/** This window would go dark with the last monitor, so it asks first. */
function togglePower({ id, name, power }: Monitor) {
  const isLastOn = power && monitorsOn().length === 1;

  if (isLocal && isLastOn) {
    openSheet(`Turn off ${name}?`, () => <TurnOffLast id={id} />);
    return;
  }

  return changeMonitor(id, { power: !power });
}

function TurnOffLast(props: { id: string }) {
  closeSheetWhen(() => !findMonitor(props.id)?.power);

  const turnOff = () => {
    closeSheet();

    return changeMonitor(props.id, { power: false });
  };

  return (
    <>
      <p class="muted">No monitor will be on. To turn one on again, use your phone or the monitor's own button.</p>
      <div class="sheet-actions">
        <button type="button" class="btn btn-primary" onClick={turnOff}>
          Turn off
        </button>
        <button type="button" class="btn" onClick={closeSheet}>
          Keep it on
        </button>
      </div>
    </>
  );
}

function InputChoices(props: { monitor: Monitor }) {
  return (
    <For each={props.monitor.inputs}>
      {(input) => (
        <Choice
          name={`input-${props.monitor.id}`}
          checked={input.code === props.monitor.input}
          onChoose={() => void changeMonitor(props.monitor.id, { input: input.code })}
        >
          {input.name}
        </Choice>
      )}
    </For>
  );
}

function openMonitor({ id, name }: Monitor) {
  openSheet(name, () => <MonitorSheet id={id} />);
}

function MonitorSheet(props: { id: string }) {
  closeSheetWhen(() => findMonitor(props.id) === undefined);

  const held = createMonitorBrightness(() => findMonitor(props.id));

  return (
    <Show when={findMonitor(props.id)}>
      {(monitor) => (
        <Show
          when={monitor().power}
          fallback={
            <>
              <p class="muted">This monitor is off.</p>
              <button type="button" class="btn btn-primary" onClick={() => togglePower(monitor())}>
                Turn on
              </button>
            </>
          }
        >
          <Fader label="Brightness" icon="brightness-6" held={held} />
          <Show when={monitor().input !== null}>
            <fieldset class="field">
              <legend class="section-title">Input</legend>
              <div class="choices choices-2">
                <InputChoices monitor={monitor()} />
              </div>
            </fieldset>
          </Show>
          <div class="sheet-actions">
            <Show when={monitor().input !== null}>
              <button type="button" class="btn" onClick={() => openInputNames(monitor(), openMonitor)}>
                <Icon name="edit" />
                Rename inputs
              </button>
            </Show>
            <button type="button" class="btn" onClick={() => togglePower(monitor())}>
              <Icon name="power-settings-new" />
              Turn off
            </button>
          </div>
        </Show>
      )}
    </Show>
  );
}

function openInputNames(monitor: Monitor, onDone: (monitor: Monitor) => void) {
  openSheet("Rename inputs", () => <InputNames id={monitor.id} onDone={() => onDone(monitor)} />);
}

function InputNames(props: { id: string; onDone: () => void }) {
  closeSheetWhen(() => findMonitor(props.id) === undefined);

  const inputs = () => findMonitor(props.id)?.inputs ?? [];

  const save = async (event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
    event.preventDefault();

    const form = new FormData(event.currentTarget);
    const names = inputs().map(({ code, name }) => ({ code, name, typed: textOf(form, String(code)) }));
    const renamed = names.filter(({ name, typed }) => typed !== name);

    await Promise.all(renamed.map(({ code, typed }) => renameInput(props.id, code, typed)));
    props.onDone();
  };

  return (
    <form class="form" onSubmit={save}>
      <p class="muted">Leave a name empty to go back to the monitor's own.</p>
      <For each={inputs()} keyed={(input) => input.code}>
        {(input) => (
          <div class="field">
            <label for={`input-${input().code}`}>{input().name}</label>
            <input
              class="input"
              id={`input-${input().code}`}
              name={String(input().code)}
              defaultValue={input().name}
              maxlength={40}
              autocomplete="off"
            />
          </div>
        )}
      </For>
      <div class="sheet-actions">
        <button type="submit" class="btn btn-primary">
          Save names
        </button>
        <button type="button" class="btn" onClick={() => props.onDone()}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function textOf(form: FormData, name: string) {
  const value = form.get(name);

  return typeof value === "string" ? value.trim() : "";
}

/** The PC window has room for every monitor's controls, so nothing there opens a sheet. */
export function MonitorPanels() {
  return (
    <Show
      when={remote.monitors.length > 0}
      fallback={
        <section class="monitors no-monitors">
          <h2 class="section-title">No monitors to control</h2>
          <p class="muted">Connect a monitor with DDC/CI turned on in its own menu and it shows up here.</p>
        </section>
      }
    >
      <section class="monitors">
        <h2 class="visually-hidden">Monitors</h2>
        <ul class="monitor-panels">
          <For each={remote.monitors}>{(monitor) => <MonitorPanel monitor={monitor} />}</For>
        </ul>
      </section>
    </Show>
  );
}

function MonitorPanel(props: { monitor: Monitor }) {
  const held = createMonitorBrightness(() => props.monitor);
  const hasKnownInput = () => props.monitor.power && props.monitor.input !== null;
  const powerLabel = () => `Turn ${props.monitor.power ? "off" : "on"}`;

  return (
    <li class="monitor-panel">
      <div class="monitor-panel-head">
        <h3 class="section-title od-truncate">{props.monitor.name}</h3>
        <Show when={hasKnownInput()}>
          <button
            type="button"
            class="key key-quiet"
            aria-label={`Rename the inputs of ${props.monitor.name}`}
            onClick={() => openInputNames(props.monitor, closeSheet)}
          >
            Rename inputs
          </button>
        </Show>
        <button
          type="button"
          class="key"
          aria-label={`${powerLabel()} ${props.monitor.name}`}
          onClick={() => togglePower(props.monitor)}
        >
          <Icon name="power-settings-new" />
          <span>{powerLabel()}</span>
        </button>
      </div>
      <Show when={props.monitor.power} fallback={<p class="small muted">Off</p>}>
        <Fader label="Brightness" icon="brightness-6" held={held} />
      </Show>
      <Show when={hasKnownInput()}>
        <fieldset>
          <legend class="visually-hidden">Input of {props.monitor.name}</legend>
          <div class="choices input-choices">
            <InputChoices monitor={props.monitor} />
          </div>
        </fieldset>
      </Show>
    </li>
  );
}

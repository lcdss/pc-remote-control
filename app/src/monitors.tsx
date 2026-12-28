import { signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { createAllBrightness, createMonitorBrightness, monitorsOn } from "./brightness";
import { changeMonitor, renameInput } from "./commands";
import { isLocal } from "./connection";
import { monitors } from "./remote";
import { isNarrow, isWide } from "./screen";
import type { Monitor } from "./types";
import { Button, Choices, closeSheet, closeSheetWhen, Fader, Field, Key, openSheet, SheetActions } from "./ui";

function findMonitor(id: string) {
  return monitors().find((monitor) => monitor.id === id);
}

export function AllBrightness(props: { title?: string; hasKeys?: boolean }) {
  const held = createAllBrightness();

  return <Fader label="Brightness" icon="brightness-6" held={held} title={props.title} hasKeys={props.hasKeys} />;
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
    <View class="-ml-2">
      <Each of={monitors()} key={(monitor) => monitor.id}>
        {(monitor) => <MonitorRow monitor={monitor()} />}
      </Each>
    </View>
  );
}

function MonitorRow(props: { monitor: Monitor }) {
  return (
    <View class="flex-row items-center gap-2">
      <BaseButton
        onPress={() => openMonitor(props.monitor)}
        class="min-h-16 flex-1 justify-center gap-0.5 rounded-(--radius) p-2 hover:bg-key active:bg-key focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        <Text class="truncate font-semibold text-foreground">{props.monitor.name}</Text>
        <Text class="truncate text-[13px] text-muted-foreground">{describeState(props.monitor)}</Text>
      </BaseButton>
      <Key
        icon="power-settings-new"
        label={`Turn ${props.monitor.power ? "off" : "on"} ${props.monitor.name}`}
        variant="quiet"
        iconColor={props.monitor.power ? "foreground" : "muted-foreground"}
        class="size-12"
        onPress={() => togglePower(props.monitor)}
      />
    </View>
  );
}

/** The PC's window would go dark with the last monitor, so it asks first. */
function togglePower({ id, name, power }: Monitor) {
  const isLastOn = power && monitorsOn().length === 1;

  if (isLocal && isLastOn) {
    openSheet(`Turn off ${name}?`, () => <TurnOffLast id={id} />);
    return;
  }

  void changeMonitor(id, { power: !power });
}

function TurnOffLast(props: { id: string }) {
  closeSheetWhen(() => !findMonitor(props.id)?.power);

  const turnOff = () => {
    closeSheet();
    void changeMonitor(props.id, { power: false });
  };

  return (
    <>
      <Text class="text-muted-foreground">
        No monitor will be on. To turn one on again, use your phone or the monitor's own button.
      </Text>
      <View class="gap-2">
        <Button label="Turn off" variant="primary" onPress={turnOff} />
        <Button label="Keep it on" onPress={closeSheet} />
      </View>
    </>
  );
}

function InputChoices(props: { monitor: Monitor }) {
  const options = () => props.monitor.inputs.map(({ code, name }) => ({ value: code, label: name }));

  return (
    <Choices<number | null>
      label={`Input of ${props.monitor.name}`}
      columns={isLocal ? "fit" : 2}
      options={options()}
      value={props.monitor.input}
      onChange={(input) => input !== null && void changeMonitor(props.monitor.id, { input })}
    />
  );
}

function openMonitor({ id, name }: Monitor) {
  openSheet(name, () => <MonitorSheet id={id} />);
}

function MonitorSheet(props: { id: string }) {
  closeSheetWhen(() => findMonitor(props.id) === undefined);

  const held = createMonitorBrightness(() => findMonitor(props.id));

  return (
    <If when={findMonitor(props.id)}>
      {(monitor) => (
        <If when={monitor().power} else={<MonitorOff monitor={monitor()} />}>
          <Fader label="Brightness" icon="brightness-6" held={held} />
          <If when={monitor().input !== null}>
            <View class="gap-2">
              <Text class="font-semibold text-foreground">Input</Text>
              <InputChoices monitor={monitor()} />
            </View>
          </If>
          <View class="gap-2">
            <If when={monitor().input !== null}>
              <Button label="Rename inputs" icon="edit" onPress={() => openInputNames(monitor(), openMonitor)} />
            </If>
            <Button label="Turn off" icon="power-settings-new" onPress={() => togglePower(monitor())} />
          </View>
        </If>
      )}
    </If>
  );
}

function MonitorOff(props: { monitor: Monitor }) {
  return (
    <>
      <Text class="text-muted-foreground">This monitor is off.</Text>
      <Button label="Turn on" variant="primary" onPress={() => togglePower(props.monitor)} />
    </>
  );
}

function openInputNames(monitor: Monitor, onDone: (monitor: Monitor) => void) {
  openSheet("Rename inputs", () => <InputNames id={monitor.id} onDone={() => onDone(monitor)} />);
}

function InputNames(props: { id: string; onDone: () => void }) {
  closeSheetWhen(() => findMonitor(props.id) === undefined);

  const inputs = () => findMonitor(props.id)?.inputs ?? [];
  /** What was typed so far, by input code. */
  const typed = signal<Record<number, string>>({});

  const save = async () => {
    const names = inputs().map(({ code, name }) => ({ code, name, next: (typed()[code] ?? name).trim() }));
    const renamed = names.filter(({ name, next }) => next !== name);
    const saved = await Promise.all(renamed.map(({ code, next }) => renameInput(props.id, code, next)));

    if (saved.every(Boolean)) {
      props.onDone();
    }
  };

  return (
    <>
      <Text class="text-muted-foreground">Leave a name empty to go back to the monitor's own.</Text>
      <Each of={inputs()} key={(input) => input.code}>
        {(input) => (
          <Field
            label={input().name}
            value={typed()[input().code] ?? input().name}
            maxLength={40}
            onChange={(name) => typed.set({ ...typed(), [input().code]: name })}
            onSubmit={save}
          />
        )}
      </Each>
      <SheetActions>
        <Button label="Save names" variant="primary" onPress={save} />
        <Button label="Cancel" onPress={props.onDone} />
      </SheetActions>
    </>
  );
}

/** The PC's window has room for every monitor's controls, so nothing there opens a sheet. */
export function MonitorPanels() {
  return (
    <If when={monitors().length > 0} else={<NoMonitors />}>
      <View class="flex-row flex-wrap gap-x-8">
        <Each of={monitors()} key={(monitor) => monitor.id}>
          {(monitor) => <MonitorPanel monitor={monitor()} />}
        </Each>
      </View>
    </If>
  );
}

function NoMonitors() {
  return (
    <View class="gap-2 border-t border-line pt-4">
      <Text role="header" class="font-semibold text-foreground">
        No monitors to control
      </Text>
      <Text class="text-muted-foreground">
        Connect a monitor with DDC/CI turned on in its own menu and it shows up here.
      </Text>
    </View>
  );
}

function MonitorPanel(props: { monitor: Monitor }) {
  const held = createMonitorBrightness(() => props.monitor);
  const hasKnownInput = () => props.monitor.power && props.monitor.input !== null;
  const powerLabel = () => `Turn ${props.monitor.power ? "off" : "on"}`;

  return (
    <View class={`grow gap-2 border-t border-line py-4 ${isWide() ? "basis-[360px]" : "basis-full"}`}>
      <View class="flex-row items-center gap-2">
        <Text role="header" class="flex-1 truncate font-semibold text-foreground">
          {props.monitor.name}
        </Text>
        <If when={hasKnownInput()}>
          <Key
            label={`Rename the inputs of ${props.monitor.name}`}
            text="Rename inputs"
            variant="quiet"
            class="px-3"
            onPress={() => openInputNames(props.monitor, closeSheet)}
          />
        </If>
        <Key
          icon={isNarrow() ? undefined : "power-settings-new"}
          label={`${powerLabel()} ${props.monitor.name}`}
          text={powerLabel()}
          class="px-3"
          onPress={() => togglePower(props.monitor)}
        />
      </View>
      <If when={props.monitor.power} else={<Text class="text-[13px] text-muted-foreground">Off</Text>}>
        <Fader label="Brightness" icon="brightness-6" held={held} isSlim />
      </If>
      <If when={hasKnownInput()}>
        <InputChoices monitor={props.monitor} />
      </If>
    </View>
  );
}

import { signal, View } from "nsh";
import { changeBrightness, renameInput } from "./commands";
import { createHeldValue } from "./held-value";
import { showMessage } from "./messages";
import { monitors } from "./remote";
import type { Monitor } from "./types";
import { Button, closeSheet, Fader, Field, openSheet } from "./ui";

export function PcTab() {
  return (
    <View class="gap-4">
      <Each of={monitors()} key={(monitor) => monitor.id}>
        {(monitor) => <MonitorCard monitor={monitor()} />}
      </Each>
    </View>
  );
}

function MonitorCard(props: { monitor: Monitor }) {
  const brightness = createHeldValue({
    reported: () => props.monitor.brightness,
    send: (value) => changeBrightness(props.monitor.id, value),
  });
  const { id } = props.monitor;

  return (
    <View class="gap-3 rounded-2xl bg-card p-4">
      <Fader label={props.monitor.name} icon="brightness-6" held={brightness} />
      <Button
        label={`Rename the inputs of ${props.monitor.name}`}
        onPress={() => openSheet("Input names", () => <InputNames monitor={id} />)}
      />
    </View>
  );
}

function InputNames(props: { monitor: string }) {
  const inputs = () => monitors().find(({ id }) => id === props.monitor)?.inputs ?? [];

  return (
    <>
      <Each of={inputs()} key={(input) => input.code}>
        {(input) => {
          const name = signal(input().name);
          const save = async () => {
            if (await renameInput(props.monitor, input().code, name())) {
              showMessage("Name saved");
            }
          };

          return <Field label={`Input ${input().code}`} value={name()} onChange={name.set} onSubmit={save} />;
        }}
      </Each>
      <Button label="Done" variant="primary" onPress={closeSheet} />
    </>
  );
}

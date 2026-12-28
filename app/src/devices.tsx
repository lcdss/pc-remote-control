import { signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { type PairingCode, resetAccess, startPairing } from "./commands";
import { showMessage } from "./messages";
import { pcAddress, refreshPcAddress } from "./pc-address";
import { devices } from "./remote";
import { clockTime, createNow, secondsToTime } from "./time";
import type { Device } from "./types";
import { Button, closeSheet, openSheet } from "./ui";

/** Set by the service, which answers with the code. */
const CODE_LIFETIME = 120_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Pairing = PairingCode & { expiresAt: number };

/** Kept while the sheet is closed, because the code still works. */
const pairing = signal<Pairing | null>(null);

/** This window has no address, because it's on the PC itself. */
function otherDevices() {
  return devices().filter((device) => device.address !== null);
}

export function DevicesKey() {
  const count = () => otherDevices().length;

  // A network can get its address after it connects
  const open = () => {
    void refreshPcAddress();
    openSheet("Devices", () => <DevicesSheet />);
  };

  return (
    <BaseButton
      accessibilityLabel={`Devices, ${count()} connected`}
      onPress={open}
      class="min-h-11 flex-row items-center gap-2 rounded-(--radius) bg-key px-4 hover:bg-key-hover active:bg-key-hover focus-visible:ring-[3px] focus-visible:ring-ring"
    >
      <Text class="font-semibold text-foreground">Devices</Text>
      <Text class="font-semibold text-muted-foreground">{count()}</Text>
    </BaseButton>
  );
}

function DevicesSheet() {
  const pair = async () => {
    const code = await startPairing();

    if (code) {
      pairing.set({ ...code, expiresAt: Date.now() + CODE_LIFETIME });
    }
  };

  return (
    <>
      <If when={pcAddress() !== null} else={<NoNetwork />}>
        <View class="gap-2">
          <If when={pairing()}>{(pairing) => <PairCard pairing={pairing()} />}</If>
          <Button
            label={pairing() ? "Get a new code" : "Pair a device"}
            variant={pairing() ? "plain" : "primary"}
            onPress={pair}
          />
        </View>
      </If>
      <View class="gap-3">
        <Text role="header" class="font-semibold text-foreground">
          Connected now
        </Text>
        <If when={otherDevices().length > 0} else={<Text class="text-[13px] text-muted-foreground">None.</Text>}>
          <View class="gap-2">
            <Each of={otherDevices()} key={(device) => device.id}>
              {(device) => <DeviceRow device={device()} />}
            </Each>
          </View>
        </If>
      </View>
      <Button
        label="Disconnect all devices"
        onPress={() => openSheet("Disconnect all devices?", () => <ResetSheet />)}
      />
    </>
  );
}

function NoNetwork() {
  return (
    <View role="status" class="gap-1 rounded-(--radius) bg-background p-4">
      <Text class="font-bold text-foreground">No network</Text>
      <Text class="text-[13px] text-muted-foreground">
        Connect this PC to the same network as your phone, then pair it here.
      </Text>
    </View>
  );
}

function PairCard(props: { pairing: Pairing }) {
  const now = createNow();
  const secondsLeft = () => Math.max(0, Math.ceil((props.pairing.expiresAt - now()) / 1_000));

  return (
    <View role="status" class="gap-1 rounded-(--radius) bg-background p-4">
      <If when={secondsLeft() > 0} else={<ExpiredCode />}>
        <Text class="text-[13px] text-muted-foreground">Open the app on your phone and pick</Text>
        <Text class="font-mono text-foreground">{pcAddress()}</Text>
        <Text class="text-[13px] text-muted-foreground">Then type this code:</Text>
        <Code code={props.pairing.code} />
        <Text class="text-[13px] text-muted-foreground">
          {`Works once. Expires in ${secondsToTime(secondsLeft())}`}
        </Text>
      </If>
    </View>
  );
}

/** In two groups to read, but a screen reader gets the digits one by one. */
function Code(props: { code: string }) {
  const digits = (text: string) => (
    <Text class="font-mono text-[36px] leading-[1.2] tracking-[0.04em] text-foreground">{text}</Text>
  );

  return (
    <View accessible role="text" accessibilityLabel={props.code.split("").join(" ")} class="flex-row gap-3">
      {digits(props.code.slice(0, 3))}
      {digits(props.code.slice(3))}
    </View>
  );
}

function ExpiredCode() {
  return (
    <>
      <Text class="font-bold text-foreground">Code expired</Text>
      <Text class="text-[13px] text-muted-foreground">Get a new code to pair a device.</Text>
    </>
  );
}

function since(connectedAt: number) {
  const date = new Date(connectedAt);
  const isToday = date.toDateString() === new Date().toDateString();

  return isToday ? clockTime(connectedAt) : `${MONTHS[date.getMonth()]} ${date.getDate()}, ${clockTime(connectedAt)}`;
}

function DeviceRow(props: { device: Device }) {
  return (
    <View class="gap-0.5">
      <Text class={`truncate font-semibold ${props.device.name ? "text-foreground" : "text-muted-foreground"}`}>
        {props.device.name ?? "Unnamed device"}
      </Text>
      <Text class="text-[13px] text-muted-foreground">
        {`${props.device.address}, since ${since(props.device.connectedAt)}`}
      </Text>
    </View>
  );
}

function ResetSheet() {
  const reset = async () => {
    if (await resetAccess()) {
      pairing.set(null);
      closeSheet();
      showMessage("All devices disconnected");
    }
  };

  return (
    <>
      <Text class="text-muted-foreground">
        Every paired device loses access and has to pair again with a new code. This window stays connected.
      </Text>
      <View class="gap-2">
        <Button label="Disconnect all" variant="primary" onPress={reset} />
        <Button label="Keep them connected" onPress={closeSheet} />
      </View>
    </>
  );
}

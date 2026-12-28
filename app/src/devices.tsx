import { type JSX, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { resetAccess, startPairing } from "./commands";
import { showMessage } from "./messages";
import { devices, pairing } from "./remote";
import { adapterWithoutWake, pcAddress, pcName, refreshThisPc } from "./this-pc";
import { clockTime, createNow, secondsToTime } from "./time";
import type { Device } from "./types";
import { watch } from "./watch";
import { Button, closeSheet, closeSheetWhen, isSheetOpen, openSheet } from "./ui";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** This window has no address, because it's on the PC itself. */
function otherDevices() {
  return devices().filter((device) => device.address !== null);
}

export function DevicesKey() {
  const count = () => otherDevices().length;

  // A network can get its address after it connects
  const open = () => {
    void refreshThisPc();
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

/** The code to show, while it works. */
function createWaitingCode() {
  const now = createNow();

  return () => {
    const { code = "", from = null, expiresAt = 0 } = pairing() ?? {};
    // The clock can be up to a second behind
    const secondsLeft = Math.floor((expiresAt - now()) / 1_000);

    return secondsLeft > 0 ? { code, from, secondsLeft } : null;
  };
}

type WaitingCode = NonNullable<ReturnType<ReturnType<typeof createWaitingCode>>>;

/** Opens the code a phone asks for. Over an open sheet, the notification is enough. */
export function followRequests() {
  watch(
    () => {
      const { from, code } = pairing() ?? {};
      return from ? `${code} ${from}` : null;
    },
    (request) => {
      const isWaiting = (pairing()?.expiresAt ?? 0) > Date.now();

      if (request && isWaiting && !isSheetOpen()) {
        openSheet(
          () => `${pairing()?.from ?? "A phone"} wants to connect`,
          () => <RequestSheet />,
        );
      }
    },
  );
}

function RequestSheet() {
  const waiting = createWaitingCode();

  closeSheetWhen(() => pairing() === null);

  return (
    <Card>
      <If when={waiting()} else={<ExpiredCode />}>
        {(waiting) => (
          <>
            <Text class="text-[13px] text-muted-foreground">Type this code on it:</Text>
            <Code waiting={waiting()} />
          </>
        )}
      </If>
    </Card>
  );
}

function DevicesSheet() {
  const waiting = createWaitingCode();

  return (
    <>
      <If when={pcAddress() !== null} else={<NoNetwork />}>
        <View class="gap-2">
          <PairCard waiting={waiting()} />
          <Button label={waiting() ? "Get a new code" : "Show a code now"} onPress={() => void startPairing()} />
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
      <If when={adapterWithoutWake()}>
        {(adapter) => (
          <View class="gap-3">
            <Text role="header" class="font-semibold text-foreground">
              Turning on from the phone
            </Text>
            <Text class="text-[13px] text-muted-foreground">
              {`Phones can't turn this PC on, because Wake on LAN is off for its network adapter, ${adapter()}.`}
            </Text>
          </View>
        )}
      </If>
      <Button
        label="Disconnect all devices"
        onPress={() => openSheet("Disconnect all devices?", () => <ResetSheet />)}
      />
    </>
  );
}

function Card(props: { children?: JSX.Element }) {
  return (
    <View role="status" class="gap-1 rounded-(--radius) bg-background p-4">
      {props.children}
    </View>
  );
}

function NoNetwork() {
  return (
    <Card>
      <Text class="font-bold text-foreground">No network</Text>
      <Text class="text-[13px] text-muted-foreground">
        Connect this PC to the same network as your phone to pair it.
      </Text>
    </Card>
  );
}

function PairCard(props: { waiting: WaitingCode | null }) {
  const invitation = (from: string | null) =>
    from
      ? `${from} wants to connect. Type this code on it:`
      : `On the phone, connect to ${pcName()} and type this code:`;

  return (
    <Card>
      <If when={props.waiting} else={<HowToPair />}>
        {(waiting) => (
          <>
            <Text class="text-[13px] text-muted-foreground">{invitation(waiting().from)}</Text>
            <Code waiting={waiting()} />
            <Text class="text-[13px] text-muted-foreground">
              If the phone doesn't find this PC, type <Text class="font-mono">{pcAddress()}</Text> there.
            </Text>
          </>
        )}
      </If>
    </Card>
  );
}

function HowToPair() {
  return (
    <>
      <Text class="font-bold text-foreground">Pair a phone</Text>
      <Text class="text-[13px] text-muted-foreground">
        {`Open the app on the phone and connect to ${pcName()}. The code shows up here.`}
      </Text>
    </>
  );
}

/** In two groups to read, but a screen reader gets the digits one by one. */
function Code(props: { waiting: WaitingCode }) {
  const code = () => props.waiting.code;
  const digits = (text: string) => (
    <Text class="font-mono text-[36px] leading-[1.2] tracking-[0.04em] text-foreground">{text}</Text>
  );

  return (
    <>
      <View accessible role="text" accessibilityLabel={code().split("").join(" ")} class="flex-row gap-3">
        {digits(code().slice(0, 3))}
        {digits(code().slice(3))}
      </View>
      <Text class="text-[13px] text-muted-foreground">
        {`Works once. Expires in ${secondsToTime(props.waiting.secondsLeft)}`}
      </Text>
    </>
  );
}

function ExpiredCode() {
  return (
    <>
      <Text class="font-bold text-foreground">Code expired</Text>
      <Text class="text-[13px] text-muted-foreground">Ask for a new one on the phone.</Text>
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
      closeSheet();
      showMessage("All devices disconnected");
    }
  };

  return (
    <>
      <Text class="text-muted-foreground">
        Every paired device loses access and has to pair again. This window stays connected.
      </Text>
      <View class="gap-2">
        <Button label="Disconnect all" variant="primary" onPress={reset} />
        <Button label="Keep them connected" onPress={closeSheet} />
      </View>
    </>
  );
}

import { cleanup, network, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { connection, WAKE_INTERVAL, wake } from "./connection";
import { searchPc } from "./pc-search";
import { POWER } from "./power";
import { isAppClosed, status } from "./remote";
import type { SystemAction } from "./types";
import { Button, Icon, type IconName } from "./ui";
import { WakePattern } from "./wake-pattern";
import { watch } from "./watch";

/** How long a PC can take to start before something is wrong. */
const START_TIMEOUT = 120_000;

/** `late` is a reboot that takes too long. */
type Wake = "idle" | "waiting" | "noAnswer" | "late";
/** `login` is a PC that is on with nobody logged in. */
type Situation = Wake | "login" | "noWifi" | "appClosed";
type Texts = [title: string, text: string];

interface Off {
  situation: Situation;
  /** What took the PC down, when that's known. */
  reason: SystemAction | null;
  /** Whether this phone knows how to turn the PC on. */
  canWake: boolean;
}

interface PcOffProps {
  reason: SystemAction | null;
  onChangeAddress: () => void;
}

/** Everything the phone shows while there is nothing to control. */
export function PcOff(props: PcOffProps) {
  const state = signal<Wake>("idle");
  const target = () => connection()?.wake;
  const off = (): Off => ({ situation: situationOf(state()), reason: props.reason, canWake: Boolean(target()) });
  const mark = () => markOf(off());
  const isRebooting = () => props.reason === "reboot" && off().situation === "idle";

  searchPc();

  watch(
    () => off().situation === "login" || off().situation === "appClosed",
    (isOn) => {
      if (isOn) {
        state.set("idle");
      }
    },
  );

  watch(isRebooting, (isWaiting) => {
    if (isWaiting) {
      const timer = setTimeout(() => state.set("late"), START_TIMEOUT);
      cleanup(() => clearTimeout(timer));
    }
  });

  const send = () => {
    const wakeTarget = target();

    if (wakeTarget) {
      // Without a network it fails, and the next one can work
      wake(wakeTarget).catch(console.error);
    }
  };

  watch(state, (current) => {
    if (current === "waiting") {
      send();
      const sending = setInterval(send, WAKE_INTERVAL);
      const timer = setTimeout(() => state.set("noAnswer"), START_TIMEOUT);

      cleanup(() => {
        clearInterval(sending);
        clearTimeout(timer);
      });
    }
  });

  return (
    <View class="w-full max-w-[560px] flex-1 self-center px-5 pt-6 pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <View class="flex-1 items-center justify-center gap-10">
        <If when={mark()}>{(icon) => <Mark icon={icon()} isWaiting={off().situation !== "noWifi"} />}</If>
        <If when={off().situation === "waiting" ? target() : undefined}>
          {(target) => (
            <View class="-mx-5 self-stretch">
              <WakePattern mac={target().mac} />
            </View>
          )}
        </If>
        <If when={canPress(off())}>
          <WakeKey label={keyLabel(off())} onPress={() => state.set("waiting")} />
        </If>
        <Message texts={describe(off())} />
      </View>
      <View class="gap-2">
        <Text class="text-center font-mono text-[13px] text-muted-foreground">{connection()?.address}</Text>
        <Button label="Change address" variant="quiet" onPress={props.onChangeAddress} />
      </View>
    </View>
  );
}

function situationOf(wake: Wake): Situation {
  // Only a PC without a session shows this screen while connected
  if (status() === "connected") {
    return "login";
  }

  if (network().kind === "none" || network().kind === "cellular") {
    return "noWifi";
  }

  return isAppClosed() ? "appClosed" : wake;
}

/** What to show when there is nothing to press. */
function markOf({ situation, reason }: Off): IconName | null {
  switch (situation) {
    case "noWifi":
      return "wifi-off";
    case "login":
    case "appClosed":
      return "computer";
    case "idle":
      // A rebooting PC starts by itself
      return reason === "reboot" ? "restart-alt" : null;
    default:
      return null;
  }
}

function canPress(off: Off) {
  return off.canWake && off.situation !== "waiting" && markOf(off) === null;
}

function keyLabel({ situation, reason }: Off) {
  if (situation === "noAnswer") {
    return "Try again";
  }

  return reason === "suspend" ? "Wake up" : "Turn on";
}

function describe({ situation, reason, canWake }: Off): Texts {
  switch (situation) {
    case "login":
      return ["The PC is on", "Log in there and the remote opens by itself."];
    case "noWifi":
      return ["This phone isn't on Wi-Fi", "Join your home network to turn on the PC or control it."];
    case "appClosed":
      return ["The app is closed on the PC", "Open it there and the remote comes back by itself."];
    case "waiting":
      return reason === "suspend"
        ? ["Waking the PC", "This takes a few seconds."]
        : ["Starting the PC", "This can take a minute or two."];
    case "noAnswer":
      return ["The PC didn't answer", "Check that it's plugged in and that this phone is on your home network."];
    case "late":
      return [
        "The PC hasn't come back",
        canWake
          ? "It should have restarted by now. If it's off, turn it on from here."
          : "It should have restarted by now. Check it in person.",
      ];
    case "idle":
      return describeOff(reason, canWake);
  }
}

function describeOff(reason: SystemAction | null, canWake: boolean): Texts {
  const title = reason ? POWER[reason].off : "Can't reach the PC";

  if (reason === "reboot") {
    return [title, "The remote comes back once you log in there."];
  }

  if (!canWake) {
    return [
      title,
      "This phone can't turn it on. Use the PC's power button, and the remote comes back by itself. Devices on the PC says why.",
    ];
  }

  switch (reason) {
    case "suspend":
      return [title, "Wake it from here. Everything you had open is still there."];
    case "poweroff":
      return [title, "Turn it on from here, then log in there."];
    default:
      return [title, "It's probably off. If only its address changed, the app finds it for you."];
  }
}

function Mark(props: { icon: IconName; isWaiting: boolean }) {
  return (
    <View class="size-48 items-center justify-center rounded-full bg-key">
      <View class={props.isWaiting ? "animate-pulse" : ""}>
        <Icon name={props.icon} size={64} />
      </View>
    </View>
  );
}

function WakeKey(props: { label: string; onPress: () => void }) {
  return (
    <BaseButton
      onPress={props.onPress}
      class="size-48 items-center justify-center gap-2 rounded-full bg-signal transition-transform hover:bg-signal-hover active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-ring"
    >
      <Icon name="power-settings-new" size={64} color="ink" />
      <Text class="text-lg font-semibold text-ink">{props.label}</Text>
    </BaseButton>
  );
}

function Message(props: { texts: Texts }) {
  return (
    <View role="status" class="max-w-[320px] gap-2">
      <Text role="header" class="text-center text-[30px] font-bold leading-[1.2] tracking-[-0.015em] text-foreground">
        {props.texts[0]}
      </Text>
      <Text class="text-center text-muted-foreground">{props.texts[1]}</Text>
    </View>
  );
}

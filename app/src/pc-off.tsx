import { cleanup, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { connection, pairAgain, wake } from "./connection";
import { searchPc } from "./pc-search";
import { POWER } from "./power";
import type { SystemAction } from "./types";
import { Button, Icon } from "./ui";
import { watch } from "./watch";

/** A PC usually starts within a minute. */
const SLOW_AFTER = 60_000;

type Wake = "idle" | "waiting" | "slow" | "failed";
type Texts = [title: string, text: string];

const WAKE_LABEL: Record<Wake, string> = {
  idle: "Turn on",
  waiting: "Starting",
  slow: "Try again",
  failed: "Try again",
};

const WAKE_TEXT: Record<Exclude<Wake, "idle">, Texts> = {
  waiting: ["Waiting for the PC", "Signal sent. Once the PC starts, log in to continue."],
  slow: ["Still waiting for the PC", "Try again, or check that the PC is plugged in."],
  failed: ["Couldn't send the signal", "Is this phone on your home network? Join it and try again."],
};

interface PcOffProps {
  /** What took the PC down, when that's known. */
  reason: SystemAction | null;
  onChangeAddress: () => void;
}

export function PcOff(props: PcOffProps) {
  const state = signal<Wake>("idle");
  const target = () => connection()?.wake;
  const isWaiting = () => state() === "waiting";
  /** A rebooting PC starts by itself, so there is nothing to press. */
  const isRebooting = () => props.reason === "reboot" && state() === "idle";

  searchPc();

  watch(state, (current) => {
    if (current === "waiting") {
      const timer = setTimeout(() => state.set("slow"), SLOW_AFTER);
      cleanup(() => clearTimeout(timer));
    }
  });

  const turnOn = async () => {
    const wakeTarget = target();

    if (!wakeTarget) {
      return;
    }

    try {
      await wake(wakeTarget);
      state.set("waiting");
    } catch (error) {
      console.error(error);
      state.set("failed");
    }
  };

  const texts = () => {
    const current = state();

    return current === "idle" ? describeOff(props.reason, Boolean(target())) : WAKE_TEXT[current];
  };

  return (
    <View class="w-full max-w-[560px] flex-1 self-center px-5 pt-6 pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <View class="flex-1 items-center justify-center gap-10">
        <If when={isRebooting()}>
          <View class="size-48 items-center justify-center rounded-full bg-key">
            <View class="animate-pulse">
              <Icon name="restart-alt" size={64} />
            </View>
          </View>
        </If>
        <If when={target() && !isRebooting()}>
          <BaseButton
            onPress={turnOn}
            disabled={isWaiting()}
            class={`size-48 items-center justify-center gap-2 rounded-full transition-transform active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-ring ${isWaiting() ? "bg-key" : "bg-signal hover:bg-signal-hover"}`}
          >
            <View class={isWaiting() ? "animate-pulse" : ""}>
              <Icon name="power-settings-new" size={64} color={isWaiting() ? "foreground" : "ink"} />
            </View>
            <Text class={`text-lg font-semibold ${isWaiting() ? "text-foreground" : "text-ink"}`}>
              {WAKE_LABEL[state()]}
            </Text>
          </BaseButton>
        </If>
        <View role="status" class="max-w-[320px] gap-2">
          <Text role="header" class="text-center text-[30px] font-bold leading-[1.2] tracking-[-0.015em] text-foreground">
            {texts()[0]}
          </Text>
          <Text class="text-center text-muted-foreground">{texts()[1]}</Text>
        </View>
      </View>
      <View class="gap-2">
        <Text class="text-center font-mono text-[13px] text-muted-foreground">{connection()?.address}</Text>
        <If when={!target()}>
          <Button label="Pair again" onPress={pairAgain} />
        </If>
        <Button label="Change address" variant="quiet" onPress={props.onChangeAddress} />
      </View>
    </View>
  );
}

/** The window lives on the PC, so there only the service can be gone. */
export function ServiceGone() {
  return (
    <View role="status" class="flex-1 items-center justify-center gap-2 p-6">
      <Text role="header" class="text-center text-[30px] font-bold text-foreground">
        The service isn't answering
      </Text>
      <Text class="text-center text-muted-foreground">Trying again every few seconds.</Text>
    </View>
  );
}

function describeOff(reason: SystemAction | null, canWake: boolean): Texts {
  const title = reason ? POWER[reason].off : "Can't reach the PC";

  if (reason === "reboot") {
    return [title, "The remote comes back on its own. Log in on the PC if it asks."];
  }

  if (!canWake) {
    return [title, "This phone can't turn it on. Turn the PC on by hand, then pair this phone again to fix that."];
  }

  if (reason) {
    return [title, "Turn it on from here while this phone is on your home network."];
  }

  return [
    title,
    "It may be off, or this phone may be on another network. If its address changed, the app finds it for you.",
  ];
}

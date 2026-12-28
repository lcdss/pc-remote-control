import { computed, effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { BackHandler } from "nsh/mobile";
import { type Connection, connection } from "./connection";
import { PcTab } from "./pc-tab";
import { Artwork, OtherPlayers, PlayerKeys, PlayerSeek, PlayerText, Transport } from "./player";
import { players, sound } from "./remote";
import { MuteKey, VolumeFader } from "./sound";
import { changeTheme, THEMES, theme } from "./theme";
import { Button, Choices, closeSheet, Icon, type IconName, Key, openSheet } from "./ui";

/** Shorter screens get smaller art, so Play stays visible. */
const COMPACT_BELOW = 680;

const TABS: Record<Tab, { label: string; icon: IconName }> = {
  media: { label: "Media", icon: "music-note" },
  pc: { label: "PC", icon: "computer" },
};

type Tab = "media" | "pc";

/** Kept while the PC is off, so the remote comes back where it was. */
const tab = signal<Tab>("media");
const isCompact = () => windowSize().height < COMPACT_BELOW;

export function Phone(props: { onChangeAddress: () => void }) {
  // Android itself closes a sheet, and leaves the app from Media
  effect(() => {
    if (tab() === "pc") {
      BackHandler.on("press", () => {
        tab.set("media");
        return true;
      });
    }
  });

  return (
    <View class="w-full max-w-[560px] flex-1 self-center">
      <Header onChangeAddress={props.onChangeAddress} />
      <Scroll class="flex-1">
        <View class="px-4 pt-1 pb-6">
          <If when={tab() === "media"} else={<PcTab />}>
            <MediaTab />
          </If>
        </View>
      </Scroll>
      <Dock />
    </View>
  );
}

function Header(props: { onChangeAddress: () => void }) {
  const openConnection = () =>
    openSheet("Connection", () => (
      <ConnectionSheet connection={connection() as Connection} onChangeAddress={props.onChangeAddress} />
    ));

  return (
    <View class="flex-row items-center justify-between gap-3 px-4 pt-1 pb-2">
      <BaseButton
        onPress={openConnection}
        class="min-h-12 shrink flex-row items-center gap-2 rounded-(--radius) focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        <View class="shrink gap-0.5">
          <Text class="font-bold text-foreground">Connected</Text>
          <Text class="truncate font-mono text-[13px] text-muted-foreground">{connection()?.address}</Text>
        </View>
        <Icon name="keyboard-arrow-down" />
      </BaseButton>
      <Key
        icon="contrast"
        label="Theme"
        variant="quiet"
        class="size-12"
        onPress={() => openSheet("Theme", () => <ThemeSheet />)}
      />
    </View>
  );
}

function ConnectionSheet(props: { connection: Connection; onChangeAddress: () => void }) {
  const changeAddress = () => {
    closeSheet();
    props.onChangeAddress();
  };

  return (
    <>
      <View class="gap-0.5">
        <Text class="text-[13px] text-muted-foreground">Paired with</Text>
        <Text class="font-mono text-foreground">{props.connection.address}</Text>
      </View>
      <If when={props.connection.name}>
        <View class="gap-0.5">
          <Text class="text-[13px] text-muted-foreground">Shown on the PC as</Text>
          <Text class="font-bold text-foreground">{props.connection.name}</Text>
        </View>
      </If>
      <Button label="Change address" onPress={changeAddress} />
    </>
  );
}

export function ThemeSheet() {
  return (
    <View class="gap-2">
      <Choices options={THEMES} value={theme()} onChange={changeTheme} />
      <Text class="text-[13px] text-muted-foreground">System matches this device's light or dark setting.</Text>
    </View>
  );
}

function Dock() {
  return (
    <View
      class={`gap-2 border-t border-line bg-card px-4 pb-[calc(env(safe-area-inset-bottom)+8px)] ${isCompact() ? "pt-2" : "pt-3"}`}
    >
      <If when={sound()}>
        {(sound) => (
          <View class="flex-row gap-2">
            <MuteKey sound={sound()} />
            <View class="flex-1">
              <VolumeFader sound={sound()} />
            </View>
          </View>
        )}
      </If>
      <View role="tablist" class="flex-row gap-2">
        <Each of={Object.keys(TABS) as Tab[]}>{(name) => <TabKey name={name()} />}</Each>
      </View>
    </View>
  );
}

function TabKey(props: { name: Tab }) {
  const isCurrent = () => tab() === props.name;

  return (
    <BaseButton
      role="tab"
      accessibilityState={{ selected: isCurrent() }}
      onPress={() => tab.set(props.name)}
      class={`flex-1 flex-row items-center justify-center gap-2 rounded-(--radius) focus-visible:ring-[3px] focus-visible:ring-ring ${isCompact() ? "min-h-11" : "min-h-[52px]"}`}
    >
      <Icon name={TABS[props.name].icon} size={24} color={isCurrent() ? "ring" : "muted-foreground"} />
      <Text class={isCurrent() ? "font-bold text-foreground" : "font-medium text-muted-foreground"}>
        {TABS[props.name].label}
      </Text>
    </BaseButton>
  );
}

/** Starts with the player that is playing, and stays on one until it closes or another is picked. */
function createCurrentPlayer() {
  const picked = signal<string | null>(null);

  const name = computed<string | undefined>((previous) => {
    const isRunning = (name: string | null | undefined) => players().some((player) => player.name === name);

    if (isRunning(picked())) {
      return picked() ?? undefined;
    }

    if (isRunning(previous)) {
      return previous;
    }

    const playing = players().find((player) => player.status === "playing");

    return (playing ?? players()[0])?.name;
  });

  return { player: () => players().find((player) => player.name === name()), pick: picked.set };
}

function MediaTab() {
  const { player, pick } = createCurrentPlayer();

  return (
    <>
      <If when={player()} else={<NoPlayers />}>
        {(player) => (
          <View class={isCompact() ? "gap-2" : "gap-3"}>
            <View class="flex-row gap-3">
              <View class={isCompact() ? "w-[120px]" : "flex-1"}>
                <Artwork player={player()} />
              </View>
              <View
                class={`gap-0.5 overflow-hidden rounded-(--radius) ${isCompact() ? "flex-1" : "w-32"}`}
              >
                <PlayerKeys player={player()} class="flex-1 justify-start rounded-none px-2.5" />
              </View>
            </View>
            <PlayerText player={player()} isCompact={isCompact()} />
            <PlayerSeek player={player()} />
            <Transport player={player()} isCompact={isCompact()} />
          </View>
        )}
      </If>
      <OtherPlayers current={player()?.name} onPick={pick} />
    </>
  );
}

function NoPlayers() {
  return (
    <View class="items-center gap-2 px-2 pt-[72px] pb-12">
      <Text role="header" class="text-center text-[26px] font-bold text-foreground">
        No players open
      </Text>
      <Text class="text-center text-muted-foreground">
        Start something on the PC and its controls show up here.
      </Text>
    </View>
  );
}

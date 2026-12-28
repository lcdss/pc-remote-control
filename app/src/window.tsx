import { colorScheme, Image, type JSX, Scroll, Text, View, windowSize } from "nsh";
import logoDark from "../assets/logo-dark.svg";
import logoLight from "../assets/logo-light.svg";
import { monitorsOn } from "./brightness";
import { DevicesKey, followRequests } from "./devices";
import { AllBrightness, MonitorPanels } from "./monitors";
import {
  BarArtwork,
  createCurrentPlayer,
  CurrentPlayer,
  OtherPlayers,
  PlayerKeys,
  PlayerSeek,
  PlayerSummary,
  Transport,
} from "./player";
import { POWER } from "./power";
import { openPower } from "./power-sheet";
import { Presets } from "./presets";
import { sound } from "./remote";
import { PendingSchedule, schedule } from "./schedule";
import { isNarrow, isWide } from "./screen";
import { MuteKey, SoundOutputRow, VolumeFader } from "./sound";
import { ThemeKey } from "./theme-key";
import { followThisPc, pcAddress, pcName } from "./this-pc";
import type { SystemAction } from "./types";
import { Button, Icon, Key, openSheet } from "./ui";

/** Picks the size for the window's width: under 720, up to 1023, and wider. */
function byWidth<T>(narrow: T, medium: T, wide: T) {
  if (isNarrow()) {
    return narrow;
  }

  return isWide() ? wide : medium;
}

const gutter = () => byWidth("px-4", "px-6", "px-8");

/** The window on the PC itself. */
export function PcWindow() {
  const columnPadding = () => `pb-6 ${gutter()} ${isWide() ? "pt-6" : "pt-4"}`;

  followRequests();

  return (
    <View class="flex-1">
      <WindowHead />
      <If when={schedule()}>
        <View class={`pb-3 ${gutter()}`}>
          <PendingSchedule />
        </View>
      </If>
      <View class="flex-1 flex-row border-t border-line">
        <Scroll class="flex-1">
          <View class={`max-w-[1264px] gap-6 ${columnPadding()}`}>
            <Presets />
            <MonitorPanels />
          </View>
        </Scroll>
        <Scroll class="flex-none bg-card" style={{ width: byWidth(248, 280, 340) }}>
          <View class={`gap-6 ${columnPadding()}`}>
            <If when={sound()}>
              {(sound) => (
                <View class="gap-2">
                  <VolumeFader sound={sound()} title="Volume" extra={<MuteKey sound={sound()} isInline />} hasKeys={false} />
                  <SoundOutputRow sound={sound()} />
                </View>
              )}
            </If>
            <If when={monitorsOn().length > 1}>
              <AllBrightness title="Brightness, all monitors" hasKeys={false} />
            </If>
          </View>
        </Scroll>
      </View>
      <PlayerBar />
    </View>
  );
}

function WindowHead() {
  followThisPc();

  return (
    <View class={`flex-row items-center justify-between gap-4 py-3 ${gutter()}`}>
      <View class="shrink flex-row items-center gap-3">
        <Image src={colorScheme() === "dark" ? logoDark : logoLight} style={{ width: 36, height: 36 }} />
        <View class="shrink gap-0.5">
          <Text class="truncate font-bold text-foreground">{pcName()}</Text>
          <Text class={`truncate text-[13px] text-muted-foreground ${pcAddress() ? "font-mono" : ""}`}>
            {pcAddress() === null ? "No network" : pcAddress()}
          </Text>
        </View>
      </View>
      <View class="flex-row items-center gap-2">
        <ThemeKey />
        <DevicesKey />
        <Button label="Power" icon="power-settings-new" onPress={() => openPower()} />
      </View>
    </View>
  );
}

function PlayerBar() {
  const { player, pick } = createCurrentPlayer();
  const openPlayers = () => openSheet("Players", () => <PlayersSheet current={player} onPick={pick} />);

  return (
    <View class="border-t border-line bg-card">
      <CurrentPlayer player={player()} else={<NoPlayers />}>
        {(player) => (
          <View class={`pb-2 pt-3 ${gutter()}`}>
            <View class={`flex-row items-center ${isNarrow() ? "gap-3" : "gap-4"}`}>
              <BarArtwork player={player()} />
              <PlayerSummary player={player()} />
              <View style={{ width: byWidth(168, 208, 280) }}>
                <Transport player={player()} size="bar" />
              </View>
              <Key icon="more-horiz" label="Players" text="Players" class="px-2" onPress={openPlayers} />
            </View>
            <PlayerSeek player={player()} isInline />
          </View>
        )}
      </CurrentPlayer>
    </View>
  );
}

function NoPlayers() {
  return (
    <View class={`flex-row items-baseline gap-3 py-5 ${gutter()}`}>
      <Text role="header" class="font-bold text-foreground">
        No players open
      </Text>
      <Text class="text-[13px] text-muted-foreground">Start something and its controls show up here.</Text>
    </View>
  );
}

type CurrentPlayerPick = ReturnType<typeof createCurrentPlayer>;

function PlayersSheet(props: { current: CurrentPlayerPick["player"]; onPick: CurrentPlayerPick["pick"] }) {
  return (
    <View>
      <CurrentPlayer player={props.current()} else={<Text class="text-muted-foreground">No players open</Text>}>
        {(player) => (
          <View class="gap-2">
            <Text role="header" class="font-semibold text-foreground">
              {player().id}
            </Text>
            <View class="flex-row flex-wrap gap-0.5 overflow-hidden rounded-(--radius)">
              <PlayerKeys player={player()} layout="wrap" />
            </View>
          </View>
        )}
      </CurrentPlayer>
      <OtherPlayers current={props.current()?.name} onPick={props.onPick} />
    </View>
  );
}

function Centered(props: { children?: JSX.Element }) {
  return (
    <View role="status" class="flex-1 items-center justify-center gap-2 p-6">
      {props.children}
    </View>
  );
}

function Title(props: { text: string }) {
  return (
    <Text role="header" class="text-center text-[26px] font-bold leading-[1.2] tracking-[-0.015em] text-foreground">
      {props.text}
    </Text>
  );
}

export function WaitingForService() {
  return (
    <Centered>
      <Title text="Waiting for the service" />
    </Centered>
  );
}

export function GoingDown(props: { action: SystemAction }) {
  return (
    <Centered>
      <View class="animate-pulse">
        <Icon name={POWER[props.action].icon} size={48} />
      </View>
      <Title text={POWER[props.action].progress} />
    </Centered>
  );
}

/** Quit from the tray stops the service, and only Start brings it back. */
export function ServiceStopped(props: { error: string; onStart: () => void }) {
  return (
    <Centered>
      <Title text="The service isn't running" />
      <Text class="text-center text-muted-foreground">
        Until it starts, this window and your phone can't control the PC.
      </Text>
      <Text role="alert" class="text-center text-sm text-error">
        {props.error}
      </Text>
      <StartKey onPress={props.onStart} />
    </Centered>
  );
}

export function ServiceGone(props: { onStart: () => void }) {
  return (
    <Centered>
      <Title text="The service isn't answering" />
      <Text class="text-center text-muted-foreground">
        Trying again every few seconds. If this stays, start it here.
      </Text>
      <StartKey onPress={props.onStart} />
    </Centered>
  );
}

function StartKey(props: { onPress: () => void }) {
  return (
    <View class="mt-4 w-full max-w-[240px]">
      <Button label="Start" variant="primary" onPress={props.onPress} />
    </View>
  );
}

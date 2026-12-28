import { computed, Image, type JSX, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { controlPlayer } from "./commands";
import { isLocal } from "./connection";
import { createCoverArt } from "./cover-art";
import { createHeldValue } from "./held-value";
import { players } from "./remote";
import { schedule } from "./schedule";
import { Seek } from "./seek";
import { volumeIcon } from "./sound";
import { createPosition } from "./time";
import type { Player } from "./types";
import { Button, closeSheet, closeSheetWhen, Fader, Icon, type IconName, Key, openSheet } from "./ui";

const SEEK_BACK = -10;
const SEEK_FORWARD = 30;
const RATES = [0.5, 1, 1.5, 2, 3];
const MIN_RATE = 0.5;
const MAX_RATE = 3;
const STATUS = { playing: "Playing", paused: "Paused", stopped: "Stopped" };

type SimpleCommand = "play" | "pause" | "next" | "previous" | "quit" | "fullscreen" | "raise";

const send = (name: string, command: SimpleCommand) => void controlPlayer(name, { command });

export function titleOf(player: Player) {
  return player.title || player.id;
}

function artistsOf(player: Player) {
  return (player.artists ?? []).filter((artist) => artist.trim()).join(", ");
}

function canSeek(player: Player) {
  return player.canControl && player.hasPosition && player.position !== undefined && Boolean(player.length);
}

function canToggle(player: Player) {
  return player.canControl && (player.status === "playing" ? player.canPause : player.canPlay);
}

function toggle({ name, status }: Player) {
  send(name, status === "playing" ? "pause" : "play");
}

function findPlayer(name: string) {
  return players().find((player) => player.name === name);
}

interface CoverProps {
  player: Player;
  class?: string;
  /** Gives the view the shape of the image, on the side its class leaves open. */
  isWhole?: boolean;
  /** Decoration next to a title doesn't need a name. */
  hasLabel?: boolean;
  fallback: JSX.Element;
}

function Cover(props: CoverProps) {
  const cover = createCoverArt(() => props.player);
  const failed = signal<string | null>(null);
  const ratio = signal(1);
  const shown = () => (cover() === failed() ? null : cover());

  return (
    <If when={shown()} else={props.fallback}>
      {(cover) => (
        <Image
          src={cover()}
          accessibilityLabel={props.hasLabel ? `Cover art for ${titleOf(props.player)}` : undefined}
          onLoad={({ size }) => ratio.set(size.width / size.height)}
          onError={() => failed.set(cover())}
          class={`object-cover ${props.class ?? ""}`}
          style={props.isWhole ? { aspectRatio: ratio() } : {}}
        />
      )}
    </If>
  );
}

export function Artwork(props: { player: Player; isCompact: boolean }) {
  return (
    <Cover
      player={props.player}
      isWhole
      hasLabel
      class="w-full"
      fallback={
        <View class="aspect-square w-full items-center justify-center gap-2">
          <Icon name="music-note" size={props.isCompact ? 40 : 56} color="muted-foreground" />
          <Text class="text-[13px] text-muted-foreground">No artwork</Text>
        </View>
      }
    />
  );
}

export function PlayerText(props: { player: Player; isCompact: boolean }) {
  return (
    <View class="gap-1">
      <Text
        role="header"
        class={`text-[26px] font-bold leading-[1.2] tracking-[-0.015em] text-foreground ${props.isCompact ? "line-clamp-1" : "line-clamp-2"}`}
      >
        {titleOf(props.player)}
      </Text>
      <If when={artistsOf(props.player)}>
        <Text class={`text-foreground ${props.isCompact && schedule() ? "line-clamp-1" : "line-clamp-2"}`}>{artistsOf(props.player)}</Text>
      </If>
      <Text class="truncate text-[13px] text-muted-foreground">{props.player.id}</Text>
    </View>
  );
}

function formatRate(rate: number) {
  return `${rate.toFixed(1)}×`;
}

/** Next to the keys of the PC's window, as tall as the bar allows. */
export function BarArtwork(props: { player: Player }) {
  return (
    <Cover
      player={props.player}
      isWhole
      hasLabel
      class="h-14 max-w-[100px] rounded-[6px]"
      fallback={
        <View class="size-14 items-center justify-center rounded-[6px] bg-key">
          <Icon name="music-note" size={28} color="muted-foreground" />
        </View>
      }
    />
  );
}

export function PlayerSummary(props: { player: Player }) {
  return (
    <View class="flex-1">
      <Text role="header" class="truncate text-lg font-bold leading-[1.35] tracking-[-0.015em] text-foreground">
        {titleOf(props.player)}
      </Text>
      <If when={artistsOf(props.player)}>
        {(artists) => <Text class="truncate text-[13px] text-muted-foreground">{artists()}</Text>}
      </If>
    </View>
  );
}

type KeysLayout = "column" | "grid" | "wrap";

/** Everything about the player that isn't its transport. */
export function PlayerKeys(props: { player: Player; layout: KeysLayout }) {
  const { id, name } = props.player;
  const volume = () => (props.player.canControl && props.player.hasVolume ? props.player.volume : undefined);
  const rate = () =>
    props.player.canControl && props.player.canSetPlaybackRate ? props.player.playbackRate : undefined;
  const look = () => {
    if (props.layout === "column") {
      return "flex-1 justify-start rounded-none px-2.5";
    }

    if (props.layout === "wrap") {
      return "grow rounded-none px-3";
    }

    // The banner of a scheduled action takes the room the cover had
    return `grow rounded-none px-1 ${schedule() ? "basis-[30%]" : "basis-[45%]"}`;
  };
  /** A grid leaves no room for icons. */
  const icon = (name: IconName) => (props.layout === "grid" ? undefined : name);
  const screen = () => (props.player.fullscreen ? "Exit full" : "Full screen");

  return (
    <>
      <If when={volume() !== undefined}>
        <Key
          icon={icon(volumeIcon(volume() ?? 0))}
          label={`${id} volume, ${volume()}%`}
          // On the phone the PC's own volume is on the same screen
          text={isLocal ? `Volume ${volume()}%` : id}
          detail={isLocal ? undefined : `${volume()}%`}
          class={look()}
          onPress={() => openSheet(`${id} volume`, () => <PlayerVolume name={name} />)}
        />
      </If>
      <If when={rate() !== undefined}>
        <Key
          icon={icon("speed")}
          label={`Playback speed, ${formatRate(rate() ?? 1)}`}
          text={`Speed ${formatRate(rate() ?? 1)}`}
          class={look()}
          onPress={() => openSheet("Playback speed", () => <PlayerRate name={name} />)}
        />
      </If>
      <If when={props.player.canSetFullscreen}>
        <Key
          icon={icon(props.player.fullscreen ? "fullscreen-exit" : "fullscreen")}
          label={screen()}
          text={screen()}
          class={look()}
          onPress={() => send(name, "fullscreen")}
        />
      </If>
      <If when={props.player.canRaise}>
        <Key
          icon={icon("center-focus-weak")}
          label="Show the player on the PC"
          text="Show on PC"
          class={look()}
          onPress={() => send(name, "raise")}
        />
      </If>
      <If when={props.player.canQuit}>
        <Key
          icon={icon("close")}
          label={`Quit ${id}`}
          text="Quit"
          class={look()}
          onPress={() => openSheet(`Quit ${id}?`, () => <QuitPlayer name={name} />)}
        />
      </If>
    </>
  );
}

function PlayerVolume(props: { name: string }) {
  closeSheetWhen(() => findPlayer(props.name) === undefined);

  const held = createHeldValue({
    reported: () => findPlayer(props.name)?.volume ?? 0,
    send: (value) => controlPlayer(props.name, { command: "volume", value }),
  });

  return <Fader label="Volume" icon={volumeIcon(held.value())} held={held} />;
}

function PlayerRate(props: { name: string }) {
  closeSheetWhen(() => findPlayer(props.name) === undefined);

  const held = createHeldValue({
    reported: () => findPlayer(props.name)?.playbackRate ?? 1,
    send: (value) => controlPlayer(props.name, { command: "rate", value }),
    tolerance: 0.01,
  });

  return (
    <>
      <Fader
        label="Speed"
        icon="speed"
        held={held}
        min={MIN_RATE}
        max={MAX_RATE}
        step={0.1}
        nudge={0.1}
        format={formatRate}
      />
      <View class="flex-row gap-0.5 overflow-hidden rounded-(--radius)">
        <Each of={RATES}>
          {(rate) => (
            <BaseButton
              onPress={() => void held.commit(rate())}
              class="min-h-12 flex-1 items-center justify-center bg-key hover:bg-key-hover active:bg-key-hover focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring"
            >
              <Text class="text-sm font-semibold text-foreground">{rate()}×</Text>
            </BaseButton>
          )}
        </Each>
      </View>
    </>
  );
}

function QuitPlayer(props: { name: string }) {
  closeSheetWhen(() => findPlayer(props.name) === undefined);

  const quit = () => {
    closeSheet();
    send(props.name, "quit");
  };

  return (
    <>
      <Text class="text-muted-foreground">The player closes on the PC.</Text>
      <View class="gap-2">
        <Button label="Quit player" variant="primary" onPress={quit} />
        <Button label="Keep it open" onPress={closeSheet} />
      </View>
    </>
  );
}

export function PlayerSeek(props: { player: Player; isInline?: boolean }) {
  return (
    <If when={canSeek(props.player)}>
      <Seek player={props.player} isInline={props.isInline} />
    </If>
  );
}

const TRANSPORT = {
  tall: { height: "h-16", icon: 32, playIcon: 40 },
  short: { height: "h-14", icon: 32, playIcon: 40 },
  bar: { height: "h-12", icon: 28, playIcon: 32 },
};

export function Transport(props: { player: Player; size: keyof typeof TRANSPORT }) {
  const position = createPosition(() => props.player);
  const isPlaying = () => props.player.status === "playing";
  const hasTracks = () => props.player.canGoNext || props.player.canGoPrevious;
  const canJump = () => canSeek(props.player) && props.player.status !== "stopped";
  const size = () => TRANSPORT[props.size];

  const jump = (seconds: number) => {
    const value = Math.min(Math.max(position() + seconds, 0), props.player.length ?? 0);
    void controlPlayer(props.player.name, { command: "position", value });
  };

  const sideKey = (icon: IconName, label: string, isEnabled: () => boolean, onPress: () => void) => (
    <Key
      icon={icon}
      label={label}
      size={size().icon}
      class={`flex-1 rounded-none ${size().height}`}
      isDisabled={!isEnabled()}
      onPress={onPress}
    />
  );

  return (
    <View class="flex-row gap-0.5 overflow-hidden rounded-(--radius)">
      <If when={hasTracks()} else={sideKey("replay-10", "Back 10 seconds", canJump, () => jump(SEEK_BACK))}>
        {sideKey("skip-previous", "Previous", () => props.player.canGoPrevious, () => send(props.player.name, "previous"))}
      </If>
      <Key
        icon={isPlaying() ? "pause" : "play-arrow"}
        label={isPlaying() ? "Pause" : "Play"}
        variant="play"
        size={size().playIcon}
        class={`flex-[1.7] rounded-none ${size().height}`}
        isDisabled={!canToggle(props.player)}
        onPress={() => toggle(props.player)}
      />
      <If when={hasTracks()} else={sideKey("forward-30", "Forward 30 seconds", canJump, () => jump(SEEK_FORWARD))}>
        {sideKey("skip-next", "Next", () => props.player.canGoNext, () => send(props.player.name, "next"))}
      </If>
    </View>
  );
}

/** Starts with the player that is playing, and stays on one until it closes or another is picked. */
export function createCurrentPlayer() {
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

interface CurrentPlayerProps {
  player: Player | undefined;
  children: (player: () => Player) => JSX.Element;
  else: JSX.Element;
}

/** Starts over for another player, so nothing acts on the one before. */
export function CurrentPlayer(props: CurrentPlayerProps) {
  const shown = () => (props.player ? [props.player] : []);

  return (
    <If when={props.player} else={props.else}>
      <Each of={shown()} key={(player) => player.name}>
        {(player) => props.children(player)}
      </Each>
    </If>
  );
}

export function OtherPlayers(props: { current: string | undefined; onPick: (name: string) => void }) {
  const others = () => players().filter((player) => player.name !== props.current);

  return (
    <If when={others().length > 0}>
      <View class="mt-6 gap-1">
        <Text role="header" class="font-semibold text-foreground">
          Other players
        </Text>
        <View class="-ml-2">
          <Each of={others()} key={(player) => player.name}>
            {(player) => <PlayerRow player={player()} onPick={props.onPick} />}
          </Each>
        </View>
      </View>
    </If>
  );
}

function PlayerRow(props: { player: Player; onPick: (name: string) => void }) {
  const isPlaying = () => props.player.status === "playing";
  const status = () => `${STATUS[props.player.status ?? "stopped"]}, ${props.player.id}`;

  return (
    <View class="flex-row items-center gap-2">
      <BaseButton
        onPress={() => props.onPick(props.player.name)}
        class="min-h-16 flex-1 flex-row items-center gap-3 rounded-(--radius) p-2 hover:bg-key active:bg-key focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        <Cover
          player={props.player}
          class="size-12 rounded-[6px]"
          fallback={
            <View class="size-12 items-center justify-center">
              <Icon name="music-note" size={24} color="muted-foreground" />
            </View>
          }
        />
        <View class="flex-1 gap-0.5">
          <Text class="truncate font-semibold text-foreground">{titleOf(props.player)}</Text>
          <Text class="truncate text-[13px] text-muted-foreground">{status()}</Text>
        </View>
      </BaseButton>
      <Key
        icon={isPlaying() ? "pause" : "play-arrow"}
        label={`${isPlaying() ? "Pause" : "Play"} ${props.player.id}`}
        variant="quiet"
        size={28}
        iconColor={isPlaying() ? "ring" : undefined}
        class="size-12"
        isDisabled={!canToggle(props.player)}
        onPress={() => toggle(props.player)}
      />
    </View>
  );
}

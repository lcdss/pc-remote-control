import { For, Show } from "solid-js";
import { executeMediaPlayerAction } from "../api";
import { remote } from "../events";
import type { IconName } from "../icons";
import { createCoverArt } from "../primitives/create-cover-art";
import { createHeldValue } from "../primitives/create-held-value";
import { createPosition } from "../primitives/create-position";
import type { PlayerInfo } from "../types";
import { secondsToTime } from "../utils";
import { closeSheet, closeSheetWhen, Fader, Icon, openSheet } from "./ui";
import { volumeIcon } from "./volume-icon";

const SEEK_BACK = -10;
const SEEK_FORWARD = 30;
const RATES = [0.5, 1, 1.5, 2, 3];
const MIN_RATE = 0.5;
const MAX_RATE = 3;

type SimpleAction = "play" | "pause" | "next" | "previous" | "quit" | "fullscreen" | "raise";

function control(player: PlayerInfo, type: SimpleAction) {
  return executeMediaPlayerAction({ command: { type }, name: player.name });
}

function seekTo(player: PlayerInfo, position: number) {
  return executeMediaPlayerAction({ command: { type: "position", data: { position } }, name: player.name });
}

export function playerTitle(player: PlayerInfo) {
  return player.title || player.id;
}

function artists(player: PlayerInfo) {
  return (player.artists ?? []).filter((artist) => artist.trim()).join(", ");
}

function canSeek(player: PlayerInfo) {
  return player.canControl && player.hasPosition && player.position !== undefined && Boolean(player.length);
}

function findPlayer(name: string) {
  return remote.players.find((player) => player.name === name);
}

export function Artwork(props: { player: PlayerInfo }) {
  const cover = createCoverArt(() => props.player);

  return (
    <Show
      when={cover()}
      fallback={
        <div class="art art-empty">
          <Icon name="music-note" />
          <span class="small">No artwork</span>
        </div>
      }
    >
      {(cover) => <img class="art od-media" src={cover()} alt={`Cover art for ${playerTitle(props.player)}`} />}
    </Show>
  );
}

export function PlayerText(props: { player: PlayerInfo }) {
  return (
    <div class="player-text">
      <h1 class="title od-clamp-2">{playerTitle(props.player)}</h1>
      <p class="od-clamp-2">{artists(props.player)}</p>
      <p class="small muted od-truncate">{props.player.id}</p>
    </div>
  );
}

export function PlayerSummary(props: { player: PlayerInfo }) {
  return (
    <div>
      <h1 class="title">{playerTitle(props.player)}</h1>
      <p class="small muted od-truncate">{artists(props.player)}</p>
    </div>
  );
}

/** The name goes on the volume key where the PC's own volume is on the same screen. */
export function PlayerKeys(props: { player: PlayerInfo; hasNamedVolume?: boolean }) {
  const volume = () => (props.player.canControl && props.player.hasVolume ? props.player.volume : undefined);
  const rate = () =>
    props.player.canControl && props.player.canSetPlaybackRate ? props.player.playbackRate : undefined;

  return (
    <>
      <Show when={volume() !== undefined}>
        <button
          type="button"
          class="key"
          aria-label={`${props.player.id} volume, ${volume()}%`}
          onClick={() => openVolume(props.player)}
        >
          <Icon name={volumeIcon(volume() ?? 0)} />
          <span>
            <Show when={props.hasNamedVolume} fallback="Volume ">
              <span class="od-truncate">{props.player.id}</span>
            </Show>
            {volume()}%
          </span>
        </button>
      </Show>
      <Show when={rate() !== undefined}>
        <button
          type="button"
          class="key"
          aria-label={`Playback speed, ${formatRate(rate() ?? 1)}`}
          onClick={() => openRate(props.player)}
        >
          <Icon name="speed" />
          <span>Speed {formatRate(rate() ?? 1)}</span>
        </button>
      </Show>
      <Show when={props.player.canSetFullscreen}>
        <button type="button" class="key" onClick={() => control(props.player, "fullscreen")}>
          <Icon name={props.player.fullscreen ? "fullscreen-exit" : "fullscreen"} />
          <span>{props.player.fullscreen ? "Exit full" : "Full screen"}</span>
        </button>
      </Show>
      <Show when={props.player.canRaise}>
        <button
          type="button"
          class="key"
          aria-label="Show the player on the PC"
          onClick={() => control(props.player, "raise")}
        >
          <Icon name="center-focus-weak" />
          <span>Show on PC</span>
        </button>
      </Show>
      <Show when={props.player.canQuit}>
        <button type="button" class="key" aria-label={`Quit ${props.player.id}`} onClick={() => openQuit(props.player)}>
          <Icon name="close" />
          <span>Quit</span>
        </button>
      </Show>
    </>
  );
}

function formatRate(rate: number) {
  return `${rate.toFixed(1)}×`;
}

function openVolume({ id, name }: PlayerInfo) {
  openSheet(`${id} volume`, () => <PlayerVolume name={name} />);
}

function PlayerVolume(props: { name: string }) {
  closeSheetWhen(() => findPlayer(props.name) === undefined);

  const held = createHeldValue({
    reported: () => findPlayer(props.name)?.volume ?? 0,
    send: (volume) => executeMediaPlayerAction({ command: { type: "volume", data: { volume } }, name: props.name }),
  });

  return <Fader label="Volume" icon={volumeIcon(held.value())} held={held} />;
}

function openRate({ name }: PlayerInfo) {
  openSheet("Playback speed", () => <PlayerRate name={name} />);
}

function PlayerRate(props: { name: string }) {
  closeSheetWhen(() => findPlayer(props.name) === undefined);

  const held = createHeldValue({
    reported: () => findPlayer(props.name)?.playbackRate ?? 1,
    send: (rate) => executeMediaPlayerAction({ command: { type: "playback-rate", data: { rate } }, name: props.name }),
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
      <div class="choices choices-5">
        <For each={RATES}>
          {(rate) => (
            <button type="button" class="key" onClick={() => held.commit(rate)}>
              {rate}×
            </button>
          )}
        </For>
      </div>
    </>
  );
}

function openQuit(player: PlayerInfo) {
  const { id, name } = player;
  openSheet(`Quit ${id}?`, () => <QuitPlayer name={name} />);
}

function QuitPlayer(props: { name: string }) {
  closeSheetWhen(() => findPlayer(props.name) === undefined);

  const quit = () => {
    const player = findPlayer(props.name);
    closeSheet();

    return player && control(player, "quit");
  };

  return (
    <>
      <p class="muted">The player closes on the PC.</p>
      <div class="sheet-actions">
        <button type="button" class="btn btn-primary" onClick={quit}>
          Quit player
        </button>
        <button type="button" class="btn" onClick={closeSheet}>
          Keep it open
        </button>
      </div>
    </>
  );
}

export function Seek(props: { player: PlayerInfo }) {
  const position = createPosition(() => props.player);
  const held = createHeldValue({
    reported: position,
    send: (position) => seekTo(props.player, position),
    // It keeps playing until the PC reports back
    tolerance: 3,
  });
  const length = () => props.player.length ?? 0;
  const at = () => Math.min(held.value(), length());

  return (
    <Show when={canSeek(props.player)}>
      <div class="seek">
        <input
          type="range"
          min={0}
          max={length()}
          value={at()}
          style={{ "--p": `${(at() / length()) * 100}%` }}
          aria-label="Position"
          aria-valuetext={`${secondsToTime(at())} of ${secondsToTime(length())}`}
          onInput={(event) => held.hold(event.currentTarget.valueAsNumber)}
          onChange={(event) => held.commit(event.currentTarget.valueAsNumber)}
        />
        <div class="seek-times">
          <span>{secondsToTime(at())}</span>
          <span>{secondsToTime(length())}</span>
        </div>
      </div>
    </Show>
  );
}

function toggle(player: PlayerInfo) {
  return control(player, player.status === "playing" ? "pause" : "play");
}

function canToggle(player: PlayerInfo) {
  return player.canControl && (player.status === "playing" ? player.canPause : player.canPlay);
}

export function Transport(props: { player: PlayerInfo }) {
  const position = createPosition(() => props.player);
  const isPlaying = () => props.player.status === "playing";
  const hasTracks = () => props.player.canGoNext || props.player.canGoPrevious;
  const canJump = () => canSeek(props.player) && props.player.status !== "stopped";

  const jump = (seconds: number) => {
    const target = Math.min(Math.max(position() + seconds, 0), props.player.length ?? 0);

    return seekTo(props.player, target);
  };

  return (
    <div class="transport joined">
      <Show
        when={hasTracks()}
        fallback={
          <TransportKey
            icon="replay-10"
            label="Back 10 seconds"
            disabled={!canJump()}
            onPress={() => jump(SEEK_BACK)}
          />
        }
      >
        <TransportKey
          icon="skip-previous"
          label="Previous"
          disabled={!props.player.canGoPrevious}
          onPress={() => control(props.player, "previous")}
        />
      </Show>
      <button
        type="button"
        class="key key-play"
        aria-label={isPlaying() ? "Pause" : "Play"}
        disabled={!canToggle(props.player)}
        onClick={() => toggle(props.player)}
      >
        <Icon name={isPlaying() ? "pause" : "play-arrow"} />
      </button>
      <Show
        when={hasTracks()}
        fallback={
          <TransportKey
            icon="forward-30"
            label="Forward 30 seconds"
            disabled={!canJump()}
            onPress={() => jump(SEEK_FORWARD)}
          />
        }
      >
        <TransportKey
          icon="skip-next"
          label="Next"
          disabled={!props.player.canGoNext}
          onPress={() => control(props.player, "next")}
        />
      </Show>
    </div>
  );
}

interface TransportKeyProps {
  icon: IconName;
  label: string;
  disabled: boolean;
  onPress: () => Promise<unknown>;
}

function TransportKey(props: TransportKeyProps) {
  return (
    <button
      type="button"
      class="key"
      aria-label={props.label}
      disabled={props.disabled}
      onClick={() => props.onPress()}
    >
      <Icon name={props.icon} />
    </button>
  );
}

const STATUS = { playing: "Playing", paused: "Paused", stopped: "Stopped" };

interface OtherPlayersProps {
  current: PlayerInfo | undefined;
  onPick: (name: string) => void;
}

export function OtherPlayers(props: OtherPlayersProps) {
  const others = () => remote.players.filter((player) => player.name !== props.current?.name);

  return (
    <Show when={others().length > 0}>
      <section class="others">
        <h2 class="section-title">Other players</h2>
        <ul>
          <For each={others()}>{(player) => <PlayerRow player={player} onPick={props.onPick} />}</For>
        </ul>
      </section>
    </Show>
  );
}

function PlayerRow(props: { player: PlayerInfo; onPick: (name: string) => void }) {
  const cover = createCoverArt(() => props.player);
  const isPlaying = () => props.player.status === "playing";

  return (
    <li class="row-with-key">
      <button type="button" class="player-row" onClick={() => props.onPick(props.player.name)}>
        <Show
          when={cover()}
          fallback={
            <span class="thumb thumb-empty">
              <Icon name="music-note" />
            </span>
          }
        >
          {(cover) => <img class="thumb od-cover" src={cover()} alt="" />}
        </Show>
        <span class="od-field">
          <b class="od-truncate">{playerTitle(props.player)}</b>
          <span class="small muted od-truncate">
            {STATUS[props.player.status ?? "stopped"]}, {props.player.id}
          </span>
        </span>
      </button>
      <button
        type="button"
        class={["key", "row-key", { "is-on": isPlaying() }]}
        aria-label={`${isPlaying() ? "Pause" : "Play"} ${props.player.id}`}
        disabled={!canToggle(props.player)}
        onClick={() => toggle(props.player)}
      >
        <Icon name={isPlaying() ? "pause" : "play-arrow"} />
      </button>
    </li>
  );
}

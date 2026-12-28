import { createSignal, type Element, Match, onSettled, Show, Switch } from "solid-js";
import { readPcAddress } from "../connection";
import { remote, status } from "../events";
import { POWER } from "../power";
import { monitorsOn } from "../primitives/create-brightness";
import { createCurrentPlayer } from "../primitives/create-current-player";
import type { PlayerInfo, SystemAction } from "../types";
import { DevicesKey } from "./devices";
import { AllBrightness, MonitorPanels } from "./monitors";
import { Artwork, OtherPlayers, PlayerKeys, PlayerSummary, Seek, Transport } from "./player";
import { openPower } from "./power-sheet";
import { Presets } from "./presets";
import { PendingSchedule } from "./schedule";
import { MuteKey, SoundOutputRow, VolumeFader } from "./sound";
import { ThemeKey } from "./theme-key";
import { Icon, LogoMark, openSheet } from "./ui";

interface WindowProps {
  isDown: boolean;
  /** What is taking the PC down, when that's known. */
  reason: SystemAction | null;
}

/** The window on the PC itself. Its server runs in this same app, so it has no address or pairing screens. */
export function Window(props: WindowProps) {
  return (
    <Switch fallback={<Controls />}>
      <Match when={props.isDown && props.reason}>
        {(reason) => (
          <Centered>
            <Icon name={POWER[reason()].icon} />
            <h1 class="title">{POWER[reason()].progress}</h1>
          </Centered>
        )}
      </Match>
      <Match when={props.isDown}>
        <Centered>
          <h1 class="title">The app's server isn't answering</h1>
          <p class="muted">Trying again. If this stays, quit the app from the tray and open it again.</p>
        </Centered>
      </Match>
      <Match when={status().name === "connecting"}>
        <Centered>
          <h1 class="title">Waiting for the server</h1>
        </Centered>
      </Match>
    </Switch>
  );
}

function Centered(props: { children: Element }) {
  return (
    <div class="center" role="status">
      {props.children}
    </div>
  );
}

function Controls() {
  return (
    <div class="window">
      <WindowHead />
      <PendingSchedule />
      <main class="columns">
        <div class="col">
          <Presets />
          <MonitorPanels />
        </div>
        <aside class="col col-side" aria-label="PC controls">
          <Show when={remote.sound}>
            {(sound) => (
              <section class="group">
                <VolumeFader sound={sound()} title="Volume" extra={<MuteKey sound={sound()} />} hasKeys={false} />
                <SoundOutputRow sound={sound()} />
              </section>
            )}
          </Show>
          <Show when={monitorsOn().length > 1}>
            <AllBrightness title="Brightness, all monitors" hasKeys={false} />
          </Show>
        </aside>
      </main>
      <PlayerBar />
    </div>
  );
}

function WindowHead() {
  const [address, setAddress] = createSignal<string | null>(null);

  onSettled(() => {
    readPcAddress().then(setAddress).catch(console.error);
  });

  return (
    <header class="win-head">
      <div class="pc-name">
        <LogoMark />
        <div class="od-field">
          <b>This PC</b>
          <span class="small muted mono">{address() ?? "No network"}</span>
        </div>
      </div>
      <div class="od-row od-fixed">
        <ThemeKey />
        <DevicesKey />
        <button type="button" class="btn btn-fit" onClick={() => openPower()}>
          <Icon name="power-settings-new" />
          Power
        </button>
      </div>
    </header>
  );
}

function PlayerBar() {
  const [player, pick] = createCurrentPlayer();
  const openPlayers = () => openSheet("Players", () => <PlayersSheet player={player()} onPick={pick} />);

  return (
    <section class="player-bar" aria-label="Now playing">
      <Show
        when={player()}
        fallback={
          <div class="bar-empty">
            <h1 class="title">No players open</h1>
            <p class="small muted">Start something and its controls show up here.</p>
          </div>
        }
      >
        {(player) => (
          <>
            <div class="bar-row">
              <div>
                <Artwork player={player()} />
              </div>
              <PlayerSummary player={player()} />
              <Transport player={player()} />
              <button type="button" class="key" onClick={openPlayers}>
                <Icon name="more-horiz" />
                <span>Players</span>
              </button>
            </div>
            <div class="bar-seek">
              <Seek player={player()} />
            </div>
          </>
        )}
      </Show>
    </section>
  );
}

function PlayersSheet(props: { player: PlayerInfo | undefined; onPick: (name: string) => void }) {
  return (
    <>
      <Show when={props.player} fallback={<p class="muted">No players open</p>}>
        {(player) => (
          <div class="sheet-keys">
            <h2 class="section-title">{player().id}</h2>
            <div class="joined">
              <PlayerKeys player={player()} />
            </div>
          </div>
        )}
      </Show>
      <OtherPlayers current={props.player} onPick={props.onPick} />
    </>
  );
}

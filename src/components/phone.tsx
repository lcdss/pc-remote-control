import { createSignal, For, type Element, Show } from "solid-js";
import type { Connection } from "../connection";
import { remote } from "../events";
import type { IconName } from "../icons";
import { POWER, POWER_ACTIONS } from "../power";
import { createBackButton } from "../primitives/create-back-button";
import { createCurrentPlayer } from "../primitives/create-current-player";
import { monitorsOn } from "../primitives/create-brightness";
import { AllBrightness, MonitorList } from "./monitors";
import { Artwork, OtherPlayers, PlayerKeys, PlayerText, Seek, Transport } from "./player";
import { lock, openPower } from "./power-sheet";
import { Presets } from "./presets";
import { PendingSchedule } from "./schedule";
import { MuteKey, SoundOutputs, VolumeFader } from "./sound";
import { ThemeKey } from "./theme-key";
import { closeSheet, Icon, isSheetOpen, openSheet } from "./ui";

const TABS = {
  media: { label: "Media", icon: "music-note" },
  pc: { label: "PC", icon: "computer" },
} satisfies Record<string, { label: string; icon: IconName }>;

type Tab = keyof typeof TABS;

const TAB_NAMES = Object.keys(TABS) as Tab[];

/** Kept while the PC is off, so the remote comes back where it was. */
const [tab, setTab] = createSignal<Tab>("media");

interface PhoneProps {
  connection: Connection;
  onChangeAddress: () => void;
  extra?: Element;
}

export function Phone(props: PhoneProps) {
  createBackButton(() => {
    if (isSheetOpen()) {
      return closeSheet;
    }

    return tab() === "pc" ? () => setTab("media") : null;
  });

  const changeAddress = () => {
    closeSheet();
    props.onChangeAddress();
  };

  const openConnection = () => {
    const { address, name } = props.connection;

    openSheet("Connection", () => (
      <>
        <div class="od-field">
          <span class="small muted">Paired with</span>
          <b class="mono">{address}</b>
        </div>
        <Show when={name}>
          <div class="od-field">
            <span class="small muted">Shown on the PC as</span>
            <b>{name}</b>
          </div>
        </Show>
        <button type="button" class="btn" onClick={changeAddress}>
          Change address
        </button>
      </>
    ));
  };

  return (
    <div class="phone">
      <header class="app-head">
        <button type="button" class="link-key" onClick={openConnection}>
          <span class="od-field">
            <b>Connected</b>
            <span class="small muted mono od-truncate">{props.connection.address}</span>
          </span>
          <Icon name="keyboard-arrow-down" />
        </button>
        {props.extra}
        <ThemeKey />
      </header>
      <main class="app-main">
        <PendingSchedule />
        <div class="app-scroll">
          <Show when={tab() === "media"} fallback={<PcTab />}>
            <MediaTab />
          </Show>
        </div>
      </main>
      <section class="dock" aria-label="Volume and sections">
        <Show when={remote.sound}>
          {(sound) => (
            <div class="volume-row">
              <MuteKey sound={sound()} />
              <VolumeFader sound={sound()} />
            </div>
          )}
        </Show>
        <nav class="tabs" aria-label="Sections">
          <For each={TAB_NAMES}>
            {(name) => (
              <button
                type="button"
                class="key"
                aria-current={tab() === name ? "page" : undefined}
                onClick={() => setTab(name)}
              >
                <Icon name={TABS[name].icon} />
                <span>{TABS[name].label}</span>
              </button>
            )}
          </For>
        </nav>
      </section>
    </div>
  );
}

function MediaTab() {
  const [player, pick] = createCurrentPlayer();

  return (
    <>
      <Show
        when={player()}
        fallback={
          <div class="no-players">
            <h1 class="title">No players open</h1>
            <p class="muted">Start something on the PC and its controls show up here.</p>
          </div>
        }
      >
        {(player) => (
          <section class="player" aria-label="Now playing">
            <div class="stage">
              <div>
                <Artwork player={player()} />
              </div>
              <div class="stage-keys joined">
                <PlayerKeys player={player()} hasNamedVolume />
              </div>
            </div>
            <PlayerText player={player()} />
            <Seek player={player()} />
            <Transport player={player()} />
          </section>
        )}
      </Show>
      <OtherPlayers current={player()} onPick={pick} />
    </>
  );
}

function PcTab() {
  return (
    <div class="pc">
      <h1 class="visually-hidden">PC</h1>
      <div class="power-keys joined" role="group" aria-label="Power">
        <button type="button" class="key" onClick={lock}>
          <Icon name="lock" />
          <span>Lock</span>
        </button>
        <For each={POWER_ACTIONS}>
          {(action) => (
            <button type="button" class="key" onClick={() => openPower(action)}>
              <Icon name={POWER[action].icon} />
              <span>{POWER[action].label}</span>
            </button>
          )}
        </For>
      </div>
      <Presets />
      <Show when={remote.sound}>{(sound) => <SoundOutputs sound={sound()} />}</Show>
      <Show when={remote.monitors.length > 0}>
        <div class="monitors-now">
          <h2 class="section-title">Monitors</h2>
          <Show when={monitorsOn().length > 0}>
            <AllBrightness />
          </Show>
          <MonitorList />
        </div>
      </Show>
    </div>
  );
}

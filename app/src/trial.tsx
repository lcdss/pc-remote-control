import { effect, Image, Scroll, signal, Text, View } from "nsh";
import { BackHandler } from "nsh/mobile";
import { changeBrightness, changeVolume, controlPlayer, renameInput } from "./commands";
import { connection, isLocal, wake } from "./connection";
import { createCoverArt } from "./cover-art";
import { createHeldValue } from "./held-value";
import { showError, showMessage } from "./messages";
import { searchPc } from "./pc-search";
import { monitors, players, sound } from "./remote";
import { changeTheme, THEMES, theme } from "./theme";
import type { Monitor, Player } from "./types";
import { Button, Choices, closeSheet, Fader, Field, Icon, Key, openSheet } from "./ui";

const TABS = { media: "Media", pc: "PC" };

/** Stands in for the real screens during the trial. */
export function Trial(props: { onChangeAddress: () => void }) {
  const tab = signal<keyof typeof TABS>("media");

  effect(() => {
    if (tab() !== "media") {
      BackHandler.on("press", () => {
        tab.set("media");
        return true;
      });
    }
  });

  return (
    <View class="flex-1">
      <Scroll class="flex-1" testID="page">
        <View class="w-full max-w-[640px] gap-6 self-center p-4">
          <If when={tab() === "media"} else={<PcTab onChangeAddress={props.onChangeAddress} />}>
            <MediaTab />
          </If>
        </View>
      </Scroll>
      <View class="p-4 pt-2">
        <Choices options={TABS} value={tab()} onChange={tab.set} />
      </View>
    </View>
  );
}

function MediaTab() {
  return (
    <Each of={players()} key={(player) => player.name}>
      {(player) => <PlayerCard player={player()} />}
    </Each>
  );
}

function PlayerCard(props: { player: Player }) {
  const cover = createCoverArt(() => props.player);
  const isPlaying = () => props.player.status === "playing";
  const volume = createHeldValue({
    reported: () => Math.round(props.player.volume ?? 0),
    send: (value) => controlPlayer(props.player.name, { command: "volume", value }),
    tolerance: 1,
  });
  const send = (command: "play" | "pause" | "next" | "previous") => () =>
    void controlPlayer(props.player.name, { command });

  return (
    <View class="gap-4 rounded-2xl bg-card p-4">
      <View class="aspect-video items-center justify-center overflow-hidden rounded-(--radius) bg-key">
        <If when={cover()} else={<Icon name="music-note" size={48} color="muted-foreground" />}>
          {(cover) => (
            <Image
              src={cover()}
              accessibilityLabel={`Cover of ${props.player.title}`}
              class="absolute inset-0 object-cover"
            />
          )}
        </If>
      </View>
      <View>
        <Text class="line-clamp-2 text-[26px] font-bold text-foreground">
          {props.player.title}
        </Text>
        <Text class="text-muted-foreground">{[props.player.id, ...(props.player.artists ?? [])].join(" · ")}</Text>
      </View>
      <View class="flex-row gap-0.5 overflow-hidden rounded-(--radius)">
        <Key icon="skip-previous" label="Previous" size={32} class="h-16 flex-1 rounded-none" onPress={send("previous")} />
        <Key
          icon={isPlaying() ? "pause" : "play-arrow"}
          label={`${isPlaying() ? "Pause" : "Play"} ${props.player.id}`}
          variant="play"
          size={40}
          class="h-16 flex-[1.7] rounded-none"
          onPress={() => send(isPlaying() ? "pause" : "play")()}
        />
        <Key icon="skip-next" label="Next" size={32} class="h-16 flex-1 rounded-none" onPress={send("next")} />
      </View>
      <Fader label={`${props.player.id} volume`} icon="volume-up" held={volume} />
    </View>
  );
}

function PcTab(props: { onChangeAddress: () => void }) {
  const volume = createHeldValue({ reported: () => sound()?.volume ?? 0, send: changeVolume });

  return (
    <>
      <Choices options={THEMES} value={theme()} onChange={changeTheme} />
      <Fader label="Volume" icon="volume-up" held={volume} hasKeys={!isLocal} />
      <Each of={monitors()} key={(monitor) => monitor.id}>
        {(monitor) => <MonitorCard monitor={monitor()} />}
      </Each>
      <Button label="Change address" onPress={props.onChangeAddress} />
    </>
  );
}

function MonitorCard(props: { monitor: Monitor }) {
  const brightness = createHeldValue({
    reported: () => props.monitor.brightness,
    send: (value) => changeBrightness(props.monitor.id, value),
  });
  const { id } = props.monitor;

  return (
    <View class="gap-3 rounded-2xl bg-card p-4">
      <Fader label={props.monitor.name} icon="brightness" held={brightness} />
      <Button
        label={`Rename the inputs of ${props.monitor.name}`}
        onPress={() => openSheet("Input names", () => <InputNames monitor={id} />)}
      />
    </View>
  );
}

function InputNames(props: { monitor: string }) {
  const inputs = () => monitors().find(({ id }) => id === props.monitor)?.inputs ?? [];

  return (
    <>
      <Each of={inputs()} key={(input) => input.code}>
        {(input) => {
          const name = signal(input().name);
          const save = async () => {
            if (await renameInput(props.monitor, input().code, name())) {
              showMessage("Name saved");
            }
          };

          return <Field label={`Input ${input().code}`} value={name()} onChange={name.set} onSubmit={save} />;
        }}
      </Each>
      <Button label="Done" variant="primary" onPress={closeSheet} />
    </>
  );
}

export function PcOff(props: { onChangeAddress: () => void }) {
  searchPc();

  const turnOn = async () => {
    const target = connection()?.wake;

    if (!target) {
      showError("Pair again to turn the PC on from here");
      return;
    }

    try {
      await wake(target);
      showMessage("Turning the PC on");
    } catch (error) {
      console.error(error);
      showError("Couldn't send the signal to turn the PC on");
    }
  };

  return (
    <View class="flex-1 justify-center gap-6 p-6">
      <View class="gap-2">
        <Text role="header" class="text-[26px] font-bold text-foreground">
          Can't reach the PC
        </Text>
        <Text class="text-muted-foreground">Trying again every few seconds.</Text>
      </View>
      <If when={!isLocal}>
        <View class="gap-2">
          <Button label="Turn on" variant="primary" onPress={turnOn} />
          <Button label="Change address" variant="quiet" onPress={props.onChangeAddress} />
        </View>
      </If>
    </View>
  );
}

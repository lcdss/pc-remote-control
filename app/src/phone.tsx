import { effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { BackHandler } from "nsh/mobile";
import { rename } from "./commands";
import { type Connection, connection, deviceName, renameDevice } from "./connection";
import { PcTab } from "./pc-tab";
import { Artwork, createCurrentPlayer, CurrentPlayer, OtherPlayers, PlayerKeys, PlayerSeek, PlayerText, Transport } from "./player";
import { sound } from "./remote";
import { PendingSchedule, schedule } from "./schedule";
import { isCompact } from "./screen";
import { MuteKey, VolumeFader } from "./sound";
import { ThemeKey } from "./theme-key";
import { Button, closeSheet, Field, Icon, type IconName, openSheet, SheetActions } from "./ui";

const TABS: Record<Tab, { label: string; icon: IconName }> = {
  media: { label: "Media", icon: "music-note" },
  pc: { label: "PC", icon: "computer" },
};

type Tab = "media" | "pc";

/** Kept while the PC is off, so the remote comes back where it was. */
const tab = signal<Tab>("media");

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
      <If when={schedule()}>
        <View class="px-4 pb-3">
          <PendingSchedule />
        </View>
      </If>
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
      <ConnectionSheet
        connection={connection() as Connection}
        onRename={() => openSheet("Rename this phone", () => <RenameSheet onDone={openConnection} />)}
        onChangeAddress={props.onChangeAddress}
      />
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
      <ThemeKey />
    </View>
  );
}

interface ConnectionSheetProps {
  connection: Connection;
  onRename: () => void;
  onChangeAddress: () => void;
}

function ConnectionSheet(props: ConnectionSheetProps) {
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
      <View class="gap-0.5">
        <Text class="text-[13px] text-muted-foreground">Shown on the PC as</Text>
        <Text class="font-bold text-foreground">{deviceName()}</Text>
      </View>
      <View class="gap-2">
        <Button label="Rename this phone" onPress={props.onRename} />
        <Button label="Change address" onPress={changeAddress} />
      </View>
    </>
  );
}

function RenameSheet(props: { onDone: () => void }) {
  const name = signal(deviceName());
  const error = signal("");

  const save = () => {
    const next = name().trim();

    if (!next) {
      error.set("Give this phone a name.");
      return;
    }

    renameDevice(next);
    void rename(next);
    props.onDone();
  };

  return (
    <>
      <Field
        label="Name"
        value={name()}
        help="The PC shows it in Devices."
        error={error()}
        maxLength={40}
        autoFocus
        selectTextOnFocus
        onChange={(text) => {
          name.set(text);
          error.set("");
        }}
        onSubmit={save}
      />
      <SheetActions>
        <Button label="Save name" variant="primary" onPress={save} />
        <Button label="Cancel" onPress={props.onDone} />
      </SheetActions>
    </>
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
      <Text class={isCurrent() ? "font-bold text-foreground" : "text-muted-foreground"}>
        {TABS[props.name].label}
      </Text>
    </BaseButton>
  );
}

function MediaTab() {
  const { player, pick } = createCurrentPlayer();

  return (
    <>
      <CurrentPlayer player={player()} else={<NoPlayers />}>
        {(player) => (
          <View class={isCompact() ? "gap-2" : "gap-3"}>
            <View class="flex-row gap-3">
              <If when={!isCompact() || !schedule()}>
                <View class={`justify-center overflow-hidden rounded-[6px] bg-card ${isCompact() ? "w-[120px]" : "flex-1"}`}>
                  <Artwork player={player()} isCompact={isCompact()} />
                </View>
              </If>
              <View
                class={`gap-0.5 overflow-hidden rounded-(--radius) ${isCompact() ? "flex-1 flex-row flex-wrap" : "w-32"}`}
              >
                <PlayerKeys player={player()} layout={isCompact() ? "grid" : "column"} />
              </View>
            </View>
            <PlayerText player={player()} isCompact={isCompact()} />
            <PlayerSeek player={player()} />
            <Transport player={player()} size={isCompact() ? "short" : "tall"} />
          </View>
        )}
      </CurrentPlayer>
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

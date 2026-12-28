import { signal, Text, View } from "nsh";
import { Connect, Pair } from "./connect";
import { connection, isLocal, readLocalConnection, startService } from "./connection";
import { followRemote, status } from "./remote";
import { PcOff, Trial } from "./trial";
import { Button, closeSheetWhen, SheetHost, Toast } from "./ui";

export function App() {
  return (
    <View
      class="flex-1 bg-background"
      style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {isLocal ? <Local /> : <Phone />}
      <SheetHost />
      <Toast />
    </View>
  );
}

function Phone() {
  const isChangingAddress = signal(false);
  const changeAddress = () => isChangingAddress.set(true);
  const target = () => (isChangingAddress() ? null : connection());

  closeSheetWhen(() => !connection()?.key);

  return (
    <If when={target()} else={<Connect onDone={() => isChangingAddress.set(false)} />}>
      {(target) => (
        <If when={target().key} else={<Pair connection={target()} onChangeAddress={changeAddress} />}>
          <Remote onChangeAddress={changeAddress} />
        </If>
      )}
    </If>
  );
}

/** Starts the service only when asked to. Otherwise Quit would start it again. */
function Local() {
  const error = signal("");

  const start = async () => {
    error.set("");

    try {
      await startService();
      await readLocalConnection();
    } catch (reason) {
      console.error(reason);
      error.set(reason instanceof Error ? reason.message : String(reason));
    }
  };

  void start();

  return (
    <If when={connection()} else={<NotRunning error={error()} onStart={start} />}>
      <Remote onChangeAddress={() => {}} />
    </If>
  );
}

function NotRunning(props: { error: string; onStart: () => void }) {
  return (
    <If when={props.error} else={<Connecting />}>
      <View class="flex-1 justify-center gap-6 self-center p-6">
        <Text role="header" class="text-[26px] font-bold text-foreground">
          The service isn't running
        </Text>
        <Text class="text-muted-foreground">{props.error}</Text>
        <Button label="Start" variant="primary" onPress={props.onStart} />
      </View>
    </If>
  );
}

function Remote(props: { onChangeAddress: () => void }) {
  followRemote();
  closeSheetWhen(() => status() === "unreachable");

  return (
    <If when={status() !== "connecting"} else={<Connecting />}>
      <If when={status() === "connected"} else={<PcOff onChangeAddress={props.onChangeAddress} />}>
        <Trial onChangeAddress={props.onChangeAddress} />
      </If>
    </If>
  );
}

function Connecting() {
  return (
    <View role="status" class="gap-4 p-4">
      <Text class="font-semibold text-foreground">Connecting to the PC</Text>
      <View class="h-48 rounded-2xl bg-card" />
      <View class="h-16 rounded-2xl bg-card" />
      <View class="h-16 rounded-2xl bg-card" />
    </View>
  );
}

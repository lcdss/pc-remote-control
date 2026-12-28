import { signal, Text, View } from "nsh";
import { ChangeAddress, FindPc, Pair, type PickedPc } from "./connect";
import { connection, isLocal, readLocalConnection, startService } from "./connection";
import { PcOff } from "./pc-off";
import { Phone } from "./phone";
import { downReason, followRemote, hasSession, status } from "./remote";
import { schedule } from "./schedule";
import { closeSheetWhen, isSheetOpen, SheetHost, Toast } from "./ui";
import { GoingDown, PcWindow, ServiceGone, ServiceStopped, WaitingForService } from "./window";

export function App() {
  return (
    <View
      class="flex-1 bg-background pt-[env(safe-area-inset-top)]"
    >
      {isLocal ? <Local /> : <Paired />}
      <SheetHost />
      <If when={!isSheetOpen()}>
        <Toast class={toastPlace()} />
      </If>
    </View>
  );
}

/** On the phone below the header, and below a scheduled action to keep its Cancel readable. */
function toastPlace() {
  if (isLocal) {
    return "bottom-32";
  }

  return `top-0 ${schedule() ? "mt-[calc(env(safe-area-inset-top)+148px)]" : "mt-[calc(env(safe-area-inset-top)+68px)]"}`;
}

function Paired() {
  const isChangingAddress = signal(false);
  const isPaired = () => Boolean(connection()?.key);

  closeSheetWhen(() => !isPaired());

  return (
    <If when={isPaired()} else={<NewPhone />}>
      <If when={!isChangingAddress()} else={<ChangeAddress onDone={() => isChangingAddress.set(false)} />}>
        <Remote onChangeAddress={() => isChangingAddress.set(true)} />
      </If>
    </If>
  );
}

function NewPhone() {
  const picked = signal<PickedPc | null>(null);
  const forget = () => picked.set(null);

  return (
    <If when={picked()} else={<FindPc onPick={picked.set} />}>
      {(pc) => <Pair pc={pc()} onPaired={forget} onChooseAnother={forget} />}
    </If>
  );
}

const startError = signal("");

/** Only when the window opens or the user asks. Otherwise Quit would start it again. */
async function start() {
  startError.set("");

  try {
    await startService();
    await readLocalConnection();
  } catch (error) {
    console.error(error);
    startError.set(error instanceof Error ? error.message : String(error));
  }
}

function Local() {
  void start();

  return (
    <If when={!startError()} else={<ServiceStopped error={startError()} onStart={start} />}>
      <If when={connection()} else={<WaitingForService />}>
        <LocalRemote />
      </If>
    </If>
  );
}

function LocalRemote() {
  followRemote();
  closeSheetWhen(() => status() === "unreachable");

  return (
    <If when={downReason()} else={<LocalControls />}>
      {(action) => <GoingDown action={action()} />}
    </If>
  );
}

function LocalControls() {
  return (
    <If when={status() !== "connecting"} else={<WaitingForService />}>
      <If when={status() === "connected"} else={<ServiceGone onStart={start} />}>
        <PcWindow />
      </If>
    </If>
  );
}

function Remote(props: { onChangeAddress: () => void }) {
  const canControl = () => status() === "connected" && hasSession();

  followRemote();
  closeSheetWhen(() => !canControl());

  return (
    <If when={status() !== "connecting"} else={<Connecting />}>
      <If when={canControl()} else={<PcOff reason={downReason()} onChangeAddress={props.onChangeAddress} />}>
        <Phone onChangeAddress={props.onChangeAddress} />
      </If>
    </If>
  );
}

function Connecting() {
  return (
    <View role="status" class="gap-4 p-4">
      <Text class="font-semibold text-foreground">Connecting to the PC</Text>
      <View class="h-64 animate-pulse rounded-(--radius) bg-key" />
      <View class="h-16 animate-pulse rounded-(--radius) bg-key" />
      <View class="h-16 animate-pulse rounded-(--radius) bg-key" />
    </View>
  );
}

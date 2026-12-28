import { createSignal, Match, Show, Switch } from "solid-js";
import { type Connection, connection, isLocal } from "../connection";
import { followRemote, status } from "../events";
import { sentDown } from "../power";
import { Connect } from "./connect";
import { Pair } from "./pair";
import { PcOff } from "./pc-off";
import { Phone } from "./phone";
import { closeSheetWhen, SheetHost } from "./ui";
import { Window } from "./window";

export function App() {
  const [isChangingAddress, setChangingAddress] = createSignal(false);
  const changeAddress = () => setChangingAddress(true);

  closeSheetWhen(() => !connection()?.key);

  return (
    <div data-shell={isLocal ? "window" : "phone"}>
      <Show
        when={!isChangingAddress() && connection()}
        fallback={<Connect connection={connection()} onDone={() => setChangingAddress(false)} />}
      >
        {(connection) => (
          <Show when={connection().key} fallback={<Pair connection={connection()} onChangeAddress={changeAddress} />}>
            <Remote connection={connection()} onChangeAddress={changeAddress} />
          </Show>
        )}
      </Show>
      <SheetHost />
    </div>
  );
}

function Remote(props: { connection: Connection; onChangeAddress: () => void }) {
  followRemote(() => props.connection);

  const lostTo = () => {
    const current = status();

    return current.name === "unreachable" ? current.reason : null;
  };
  const isDown = () => sentDown() !== null || status().name === "unreachable";
  const reason = () => sentDown()?.action ?? lostTo();

  closeSheetWhen(isDown);

  return (
    <Switch fallback={<Phone connection={props.connection} onChangeAddress={props.onChangeAddress} />}>
      <Match when={isLocal}>
        <Window isDown={isDown()} reason={reason()} />
      </Match>
      <Match when={isDown()}>
        <PcOff connection={props.connection} reason={reason()} onChangeAddress={props.onChangeAddress} />
      </Match>
      <Match when={status().name === "connecting"}>
        <Connecting />
      </Match>
    </Switch>
  );
}

function Connecting() {
  return (
    <div class="loading" role="status">
      <h1 class="section-title">Connecting to the PC</h1>
      <div class="bone bone-tall" />
      <div class="bone" />
      <div class="bone" />
    </div>
  );
}

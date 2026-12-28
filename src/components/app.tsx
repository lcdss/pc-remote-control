import { createSignal, Match, Show, Switch } from "solid-js";
import { type Connection, connection, isLocal } from "../connection";
import { followRemote, status } from "../events";
import { sentDown } from "../power";
import { Connect } from "./connect";
import { DevicesKey } from "./devices";
import { Pair } from "./pair";
import { PcOff } from "./pc-off";
import { Phone } from "./phone";
import { SheetHost } from "./ui";

export function App() {
  const [isChangingAddress, setChangingAddress] = createSignal(false);
  const changeAddress = () => setChangingAddress(true);

  return (
    <div data-shell="phone">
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

  return (
    <Switch
      fallback={
        <Phone
          connection={props.connection}
          onChangeAddress={props.onChangeAddress}
          extra={<Show when={isLocal}>{<DevicesKey />}</Show>}
        />
      }
    >
      <Match when={isDown()}>
        <PcOff
          connection={props.connection}
          reason={sentDown()?.action ?? lostTo()}
          onChangeAddress={props.onChangeAddress}
        />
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

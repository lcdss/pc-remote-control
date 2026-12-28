import { createSignal, Show } from "solid-js";
import { type Connection, DEFAULT_PORT, normalizeAddress, setConnection } from "../connection";
import { LogoMark } from "./ui";

const ADDRESS = /^\s*(https?:\/\/)?[\w.-]+(:\d+)?\/?\s*$/;

interface ConnectProps {
  /** Kept when only the address changes. */
  connection: Connection | null;
  onDone: () => void;
}

export function Connect(props: ConnectProps) {
  const [address, setAddress] = createSignal(() => props.connection?.address ?? "");
  const [hasError, setError] = createSignal(false);
  const isPaired = () => Boolean(props.connection?.key);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();

    if (!ADDRESS.test(address())) {
      setError(true);
      return;
    }

    setConnection({ ...props.connection, address: normalizeAddress(address()) });
    props.onDone();
  };

  return (
    <div class="full">
      <div class="logo">
        <LogoMark />
        PC Remote Control
      </div>
      <div class="intro">
        <h1 class="title">{isPaired() ? "Change the PC's address" : "Connect to your PC"}</h1>
        <p class="muted">
          {isPaired()
            ? "This device stays paired, so the same PC won't ask for a code again."
            : "On the PC, open the app and choose Devices, then Pair a device. It shows the address to type here."}
        </p>
      </div>
      <form class="form" onSubmit={submit} novalidate>
        <div class="field">
          <label for="address">PC address</label>
          <input
            class="input mono"
            id="address"
            autofocus
            inputmode="url"
            autocapitalize="none"
            spellcheck="false"
            autocomplete="off"
            placeholder="192.168.1.100"
            value={address()}
            aria-invalid={hasError() ? "true" : undefined}
            aria-describedby="address-help address-error"
            onInput={(event) => {
              setAddress(event.currentTarget.value);
              setError(false);
            }}
          />
          <p class="small muted" id="address-help">
            Port {DEFAULT_PORT} is used if you leave it out.
          </p>
          <p class="error" id="address-error" hidden={!hasError()}>
            Type the address shown on the PC, like 192.168.1.100.
          </p>
        </div>
        <div class="sheet-actions">
          <button type="submit" class="btn btn-primary">
            Connect
          </button>
          <Show when={props.connection}>
            <button type="button" class="btn btn-quiet" onClick={() => props.onDone()}>
              Keep current address
            </button>
          </Show>
        </div>
      </form>
    </div>
  );
}

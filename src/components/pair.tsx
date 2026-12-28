import { isHTTPError } from "ky";
import { createSignal } from "solid-js";
import { pair } from "../api";
import { type Connection, setConnection } from "../connection";
import { LogoMark } from "./ui";

interface PairProps {
  connection: Connection;
  onChangeAddress: () => void;
}

export function Pair(props: PairProps) {
  const [name, setName] = createSignal(() => props.connection.name ?? "");
  const [code, setCode] = createSignal("");
  const [hasNameError, setNameError] = createSignal(false);
  const [codeError, setCodeError] = createSignal("");

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const { address } = props.connection;
    const deviceName = name().trim();

    setNameError(!deviceName);
    setCodeError(/^\d{6}$/.test(code()) ? "" : "The code has 6 digits.");

    if (!deviceName || !/^\d{6}$/.test(code())) {
      return;
    }

    try {
      const { key, wake } = await pair({ code: code() });
      setConnection({ address, key, wake, name: deviceName });
    } catch (err) {
      console.error(err);
      setCodeError(
        isHTTPError(err)
          ? "Wrong or expired code. Get a new one on the PC and try again."
          : `Can't reach the PC at ${address}. Check the address, and that this device is on the same network.`,
      );
    }
  };

  return (
    <div class="full">
      <div class="logo">
        <LogoMark />
        PC Remote Control
      </div>
      <div class="intro">
        <h1 class="title">Enter the pairing code</h1>
        <p class="muted">
          Type the 6 digits shown on the PC at <span class="mono">{props.connection.address}</span>.
        </p>
      </div>
      <form class="form" onSubmit={submit} novalidate>
        <div class="field">
          <label for="device-name">Name for this device</label>
          <input
            class="input"
            id="device-name"
            value={name()}
            placeholder="My phone"
            autocomplete="off"
            maxlength={40}
            aria-invalid={hasNameError() ? "true" : undefined}
            aria-describedby="device-name-help device-name-error"
            onInput={(event) => setName(event.currentTarget.value)}
          />
          <p class="small muted" id="device-name-help">
            The PC shows it in its list of connected devices.
          </p>
          <p class="error" id="device-name-error" hidden={!hasNameError()}>
            Give this device a name.
          </p>
        </div>
        <div class="field">
          <label for="code">Pairing code</label>
          <input
            class="input input-code"
            id="code"
            inputmode="numeric"
            autocomplete="off"
            maxlength={6}
            value={code()}
            aria-invalid={codeError() ? "true" : undefined}
            aria-describedby="code-error"
            onInput={(event) => setCode(event.currentTarget.value)}
          />
          <p class="error" id="code-error" hidden={!codeError()}>
            {codeError()}
          </p>
        </div>
        <div class="sheet-actions">
          <button type="submit" class="btn btn-primary">
            Pair
          </button>
          <button type="button" class="btn btn-quiet" onClick={() => props.onChangeAddress()}>
            Change address
          </button>
        </div>
      </form>
    </div>
  );
}

import { createSignal, For, Show } from "solid-js";
import { type PairingCode, resetAccess, startPairing } from "../connection";
import { remote } from "../events";
import { showMessage } from "../messages";
import { createNow } from "../primitives/create-now";
import type { Device } from "../types";
import { clockTime, secondsToTime } from "../utils";
import { closeSheet, openSheet } from "./ui";

/** Set by the server, which answers with the code. */
const CODE_LIFETIME = 120_000;

/** Kept while the sheet is closed, because the code still works. */
const [pairing, setPairing] = createSignal<(PairingCode & { expiresAt: number }) | null>(null);

/** This window has no address, because it's on the PC itself. */
function otherDevices() {
  return remote.devices.filter((device) => device.address !== null);
}

export function DevicesKey() {
  const count = () => otherDevices().length;

  return (
    <button
      type="button"
      class="btn btn-fit"
      aria-label={`Devices, ${count()} connected`}
      onClick={() => openSheet("Devices", () => <DevicesSheet />)}
    >
      Devices<span class="device-count num">{count()}</span>
    </button>
  );
}

function DevicesSheet() {
  const pair = async () => {
    const code = await startPairing();
    setPairing({ ...code, expiresAt: Date.now() + CODE_LIFETIME });
  };

  return (
    <div class="access">
      <div>
        <Show when={pairing()}>{(pairing) => <PairCard {...pairing()} />}</Show>
        <button type="button" class={["btn", { "btn-primary": !pairing() }]} onClick={pair}>
          {pairing() ? "Get a new code" : "Pair a device"}
        </button>
      </div>
      <section class="connected">
        <h3 class="section-title">Connected now</h3>
        <Show when={otherDevices().length > 0} fallback={<p class="small muted">None.</p>}>
          <ul class="devices" aria-label="Connected devices">
            <For each={otherDevices()}>{(device) => <DeviceRow device={device} />}</For>
          </ul>
        </Show>
      </section>
      <button type="button" class="btn" onClick={() => openSheet("Disconnect all devices?", () => <ResetSheet />)}>
        Disconnect all devices
      </button>
    </div>
  );
}

function PairCard(props: PairingCode & { expiresAt: number }) {
  const now = createNow();
  const secondsLeft = () => Math.max(0, Math.ceil((props.expiresAt - now()) / 1_000));

  return (
    <Show
      when={secondsLeft() > 0}
      fallback={
        <div class="pair-card" role="status">
          <b>Code expired</b>
          <p class="small muted">Get a new code to pair a device.</p>
        </div>
      }
    >
      <div class="pair-card">
        <p class="small muted">On the other device, connect to</p>
        <b class="mono">{props.address ?? "this PC's address"}</b>
        <p class="small muted">and type this code:</p>
        <p class="pair-code mono">{props.code}</p>
        <p class="small muted num">Works once. Expires in {secondsToTime(secondsLeft())}</p>
      </div>
    </Show>
  );
}

function since(connectedAt: number) {
  const date = new Date(connectedAt);
  const isToday = date.toDateString() === new Date().toDateString();
  const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return isToday ? clockTime(connectedAt) : `${day}, ${clockTime(connectedAt)}`;
}

function DeviceRow(props: { device: Device }) {
  return (
    <li class="od-field">
      <b class={["od-truncate", { muted: !props.device.name }]}>{props.device.name ?? "Unnamed device"}</b>
      <span class="small muted num">
        <span class="mono">{props.device.address}</span>, since {since(props.device.connectedAt)}
      </span>
    </li>
  );
}

function ResetSheet() {
  const reset = async () => {
    await resetAccess();
    setPairing(null);
    closeSheet();
    showMessage("All devices disconnected");
  };

  return (
    <>
      <p class="muted">
        Every paired device loses access and has to pair again with a new code. This window stays connected.
      </p>
      <div class="sheet-actions">
        <button type="button" class="btn btn-primary" onClick={reset}>
          Disconnect all
        </button>
        <button type="button" class="btn" onClick={closeSheet}>
          Keep them connected
        </button>
      </div>
    </>
  );
}

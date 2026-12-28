import { network, signal } from "nsh";
import { readThisPc } from "./commands";
import { DEFAULT_PORT } from "./connection";
import { watch } from "./watch";

export const pcName = signal("This PC");

/** What a phone connects to. Null without a network, and undefined until it's read. */
export const pcAddress = signal<string | null | undefined>(undefined);

/** The network adapter whose settings keep phones from turning this PC on. */
export const adapterWithoutWake = signal<string | null>(null);

export async function refreshThisPc() {
  const pc = await readThisPc();

  if (pc) {
    pcName.set(pc.name);
    adapterWithoutWake.set(pc.adapterWithoutWake);
    // With the port, as a phone that finds this PC shows it
    pcAddress.set(pc.address && `${pc.address}:${DEFAULT_PORT}`);
  }
}

/** Reads it again when the network changes, for as long as the component is mounted. */
export function followThisPc() {
  watch(
    () => `${network().online} ${network().kind}`,
    () => void refreshThisPc(),
  );
}

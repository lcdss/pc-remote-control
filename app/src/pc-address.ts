import { network, signal } from "nsh";
import { readPcAddress } from "./commands";
import { DEFAULT_PORT } from "./connection";
import { watch } from "./watch";

/** What a phone connects to. Null without a network, and undefined until it's read. */
export const pcAddress = signal<string | null | undefined>(undefined);

export async function refreshPcAddress() {
  const address = await readPcAddress();
  // With the port, as a phone that finds this PC shows it
  pcAddress.set(address && `${address}:${DEFAULT_PORT}`);
}

/** Reads it again when the network changes, for as long as the component is mounted. */
export function followPcAddress() {
  watch(
    () => `${network().online} ${network().kind}`,
    () => void refreshPcAddress(),
  );
}

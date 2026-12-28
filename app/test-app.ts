import { open } from "nsh/test";
import type { Connection } from "./src/connection";
import type { Player } from "./src/types";
import { control, PC_ADDRESS } from "./test-pc";

export const PAUSED: Partial<Player> = {
  id: "Player",
  name: "p",
  title: "No tracks",
  status: "paused",
  canPlay: true,
  canControl: true,
  hasPosition: true,
};

export const openOnPc = () => open("./App.tsx", { platform: "linux", network: "live", width: 960, height: 720 });
export const openOnPhone = (storage: Record<string, string> = {}) =>
  open("./App.tsx", { platform: "android", network: "live", storage });

/** A new phone that asked the PC for a code. */
export async function openOnCode() {
  const app = await openOnPhone();
  await app.press("Type the address instead");
  await app.type("label:PC address", PC_ADDRESS);
  await app.press("Connect");
  await app.waitFor("Type the code from your PC");

  return app;
}

/** What a paired phone keeps. */
export async function pairedWith(address: string): Promise<Connection> {
  const [key, certificate] = await Promise.all([control("key"), control("certificate")]);

  return { address, key: String(key), certificate: String(certificate), name: "Phone" };
}

export async function openPaired() {
  const app = await openOnPhone({ connection: JSON.stringify(await pairedWith(PC_ADDRESS)) });
  await app.waitFor("Sintel");

  return app;
}

import { open } from "nsh/test";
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

export async function openPaired() {
  const connection = { address: PC_ADDRESS, key: await control("key"), name: "Phone" };
  const app = await openOnPhone({ connection: JSON.stringify(connection) });
  await app.waitFor("Sintel");

  return app;
}

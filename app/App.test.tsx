import { beforeEach, expect, open, test } from "nsh/test";
import type { Player } from "./src/types";
import { control, PC_ADDRESS } from "./test-pc";

const PAUSED: Partial<Player> = {
  id: "Player",
  name: "p",
  title: "No tracks",
  status: "paused",
  canPlay: true,
  canControl: true,
  hasPosition: true,
};

beforeEach(async () => {
  await control("reset");
});

const openOnPc = () => open("./App.tsx", { platform: "linux", network: "live", width: 960, height: 720 });
const openOnPhone = (storage: Record<string, string> = {}) =>
  open("./App.tsx", { platform: "android", network: "live", storage });

async function openPaired() {
  const connection = { address: PC_ADDRESS, key: await control("key"), name: "Phone" };
  const app = await openOnPhone({ connection: JSON.stringify(connection) });
  await app.waitFor("Sintel");

  return app;
}

test("a phone connects, pairs and shows the players", async () => {
  const app = await openOnPhone();

  await app.type("label:PC address", PC_ADDRESS);
  await app.press("Connect");
  await app.waitFor("Enter the pairing code");
  await app.type("label:Name for this device", "Phone");
  await app.type("label:Pairing code", String(await control("pair")));
  await app.press("Pair");
  await app.waitFor("Sintel");

  expect(JSON.parse(app.storage().connection).name).toBe("Phone");
});

test("a rejected key leads back to pairing", async () => {
  const connection = { address: PC_ADDRESS, key: "old", name: "Phone" };
  const app = await openOnPhone({ connection: JSON.stringify(connection) });

  await app.waitFor("Enter the pairing code");
  expect(app.value("label:Name for this device")).toBe("Phone");
});

test("the window connects by itself, and again after the connection drops", async () => {
  const app = await openOnPc();
  await app.waitFor("Sintel");

  await control("drop");
  await app.waitFor("The service isn't answering");
  await app.waitFor("Sintel");
});

test("a command changes the PC, and a refused one tells why", async () => {
  const app = await openPaired();

  await app.press("label:Pause");
  await app.waitFor("label:Play");
  expect(await control("log")).toEqual([{ player: { name: "vlc", command: { command: "pause" } } }]);

  await control("refuse", true);
  await app.press("label:Play");
  await app.waitFor("That didn't work: The PC said no");
});

test("quick steps are sent once", async () => {
  const app = await openPaired();

  await app.press("label:Raise PC volume");
  await app.press("label:Raise PC volume");
  await app.waitFor("50%");
  await app.wait(500);

  expect(await control("log")).toEqual([{ sound: { volume: 50 } }]);
});

test("a slider goes back when the PC refuses the value", async () => {
  const app = await openPaired();
  await control("refuse", true);

  await app.press("label:Raise PC volume");
  await app.waitFor("45%");
  await app.waitFor("40%");
});

test("dragging a slider sends where it stops", async () => {
  const app = await openPaired();
  const slider = "role:adjustable[PC volume]";
  const width = app.layout(slider)?.width ?? 0;

  await app.drag(slider, { x: width / 4, y: 0 });
  await app.wait(300);

  const shown = Number.parseInt(app.accessibility(slider)?.value ?? "", 10);
  expect(shown).toBeGreaterThan(55);
  expect(await control("log")).toEqual([{ sound: { volume: shown } }]);
});

test("the arrow keys move the position", async () => {
  const app = await openOnPc();
  await app.waitFor("Sintel");
  await control("players", [{ ...PAUSED, position: 60, length: 888 }]);
  await app.waitFor("1:00");

  while (!app.shows("1:01")) {
    await app.keyboard.press("tab");
    await app.keyboard.press("right");
  }

  await app.wait(400);
  expect(await control("log")).toEqual([{ player: { name: "p", command: { command: "position", value: 61 } } }]);
});

test("a sheet sends its waiting step when it closes", async () => {
  const app = await openPaired();

  await app.press("label:VLC media player volume, 50%");
  await app.press("label:Raise Volume");
  await app.press("label:Close");
  await app.waitFor("Volume 55%");

  expect(await control("log")).toEqual([{ player: { name: "vlc", command: { command: "volume", value: 55 } } }]);
});

test("a sheet closes when its player disappears", async () => {
  const app = await openPaired();
  await app.press("label:Quit VLC media player");
  await app.waitFor("Quit VLC media player?");

  await control("players", [PAUSED]);
  await app.waitFor("Quit VLC media player?", { state: "gone" });
});

test("another player can be picked, and stays until it closes", async () => {
  const app = await openPaired();

  await app.press("Nightcall");
  await app.waitFor("Playing, VLC media player");
  await control("players", [PAUSED]);
  await app.waitFor("No tracks");
  expect(app.shows("Other players")).toBe(false);
});

test("a player without tracks jumps by seconds", async () => {
  const app = await openPaired();
  await control("players", [{ ...PAUSED, position: 60, length: 888 }]);

  await app.waitFor("label:Forward 30 seconds");
  await app.press("label:Forward 30 seconds");
  await app.waitUntil(() => app.shows("1:30"));

  expect(await control("log")).toEqual([{ player: { name: "p", command: { command: "position", value: 90 } } }]);
});

test("the phone tells why the PC went down, until it's back", async () => {
  const app = await openPaired();

  await control("goingDown", "suspend");
  await app.waitFor("The PC is suspended");
  await app.wait(3_500);
  expect(app.shows("The PC is suspended")).toBe(true);

  await control("reset");
  await app.waitFor("Sintel");
  await control("drop");
  await app.waitFor("Can't reach the PC");
});

test("the window stays until the PC takes the step that still waits", async () => {
  const app = await openOnPc();
  await app.waitFor("Sintel");
  await control("delay", 400);

  await app.press("label:Raise PC volume");
  await app.window("main").pressClose();
  await app.wait(200);
  expect(app.window("main").state()).not.toBeNull();
  await app.waitUntil(() => app.window("main").state() === null);

  expect(await control("log")).toEqual([{ sound: { volume: 45 } }]);
});

test("Back returns to Media", async () => {
  const app = await openPaired();

  await app.press("PC");
  await app.waitFor("LG UltraFine");
  await app.back();
  await app.waitFor("Sintel");
});

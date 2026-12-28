import { beforeEach, expect, test } from "nsh/test";
import { openPaired, PAUSED } from "./test-app";
import { control } from "./test-pc";

beforeEach(async () => {
  await control("reset");
});

test("a sheet sends its waiting step when it closes", async () => {
  const app = await openPaired();

  await app.press("label:VLC media player volume, 50%");
  await app.press("label:Raise Volume");
  await app.press("label:Close");
  await app.waitFor("label:VLC media player volume, 55%");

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
  await app.press("label:Show the player on the PC");
  expect(await control("log")).toEqual([{ player: { name: "spotify", command: { command: "raise" } } }]);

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

test("Back returns to Media", async () => {
  const app = await openPaired();

  await app.press("PC");
  await app.waitFor("LG UltraFine");
  await app.back();
  await app.waitFor("Sintel");
});

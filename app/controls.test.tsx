import { beforeEach, expect, test } from "nsh/test";
import { openOnPc, openPaired, PAUSED } from "./test-app";
import { control } from "./test-pc";

beforeEach(async () => {
  await control("reset");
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
  // The sliders on the way took a step too
  expect(await control("log")).toContainEqual({ player: { name: "p", command: { command: "position", value: 61 } } });
});

test("the window stays until the PC takes the step that still waits", async () => {
  const app = await openOnPc();
  await app.waitFor("Sintel");
  await control("delay", 400);

  await app.press("label:Raise Brightness >> nth=0");
  await app.window("main").pressClose();
  await app.wait(200);
  expect(app.window("main").state()).not.toBeNull();
  await app.waitUntil(() => app.window("main").state() === null);

  expect(await control("log")).toEqual([{ monitor: { id: "m1", change: { brightness: 45 } } }]);
});

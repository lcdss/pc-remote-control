import { beforeEach, expect, test } from "nsh/test";
import { openOnPc, openPaired } from "./test-app";
import { control } from "./test-pc";

beforeEach(async () => {
  await control("reset");
});

async function openPcTab() {
  const app = await openPaired();
  await app.press("PC");
  await app.waitFor("LG UltraFine");

  return app;
}

test("the slider for all monitors moves each by the same amount", async () => {
  const app = await openPcTab();

  await app.press("label:Raise Brightness");
  await app.waitFor("DisplayPort-1, 45%");
  await app.waitFor("HDMI-1, 65%");

  expect(await control("log")).toEqual([
    { monitor: { id: "m1", change: { brightness: 45 } } },
    { monitor: { id: "m2", change: { brightness: 65 } } },
  ]);
});

test("a monitor's sheet follows its power and input", async () => {
  const app = await openPcTab();

  await app.press("LG UltraFine");
  await app.press("HDMI-2");
  await app.waitFor("HDMI-2, 40%");
  await app.press("Turn off");
  await app.waitFor("This monitor is off.");
  await app.press("Turn on");
  await app.waitFor("Rename inputs");
});

test("an input gets a name, and an empty one gives back its own", async () => {
  const app = await openPcTab();

  await app.press("LG UltraFine");
  await app.press("Rename inputs");
  await app.clear("label:DisplayPort-1");
  await app.type("label:DisplayPort-1", "Computer");
  await app.press("Save names");
  await app.waitFor("Computer, 40%");

  await app.press("Rename inputs");
  await app.clear("label:Computer");
  await app.press("Save names");
  await app.waitFor("DisplayPort-1, 40%");
});

test("only the window asks before it turns off the last monitor", async () => {
  const app = await openOnPc();
  await app.waitFor("Sintel");
  await app.press("PC");

  await app.press("label:Turn off LG UltraFine");
  await app.waitFor("Off");
  await app.press("label:Turn off DELL S2721DGF");
  await app.waitFor("Turn off DELL S2721DGF?");
  expect(await control("log")).toHaveLength(1);

  await app.press("Turn off");
  await app.waitFor("label:Turn on DELL S2721DGF");
  expect(app.shows("Turn off DELL S2721DGF?")).toBe(false);
});

test("another sound output can be picked", async () => {
  const app = await openPcTab();

  await app.press("Headphones");
  await app.waitUntil(() => app.accessibility("role:radio[Headphones]")?.checked === "true");

  expect(await control("log")).toEqual([{ sound: { output: "headphones" } }]);
});

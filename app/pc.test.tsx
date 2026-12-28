import { beforeEach, expect, test } from "nsh/test";
import { openPaired } from "./test-app";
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

test("a refused input stays unmarked", async () => {
  const app = await openPcTab();
  await app.press("LG UltraFine");
  await control("refuse", true);

  await app.press("HDMI-2");
  await app.waitFor("That didn't work: The PC said no");

  expect(app.accessibility("role:radio[HDMI-2]")?.checked).toBe("false");
  expect(app.accessibility("role:radio[DisplayPort-1]")?.checked).toBe("true");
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

test("another sound output can be picked", async () => {
  const app = await openPcTab();

  await app.press("Headphones");
  await app.waitUntil(() => app.accessibility("role:radio[Headphones]")?.checked === "true");

  expect(await control("log")).toEqual([{ sound: { output: "headphones" } }]);
});

test("a preset is made, applied, changed and deleted", async () => {
  const app = await openPcTab();

  await app.press("New preset");
  await app.press("Save preset");
  await app.waitFor("Give the preset a name.");
  await app.type("label:Name", "Movie");
  await app.press("label:Set volume");
  await app.press("label:Raise Volume");
  await app.scroll("label:Set volume", 400);
  await app.press("Off >> nth=0");
  await app.press("Save preset");
  await app.waitFor("LG UltraFine off, DELL S2721DGF 60%, volume 45%");
  expect(await control("log")).toEqual([]);

  await app.press("Movie");
  await app.waitFor("Movie applied");
  expect(await control("log")).toEqual([
    { sound: { volume: 45 } },
    { monitor: { id: "m1", change: { power: false } } },
    { monitor: { id: "m2", change: { brightness: 60, input: 17, power: true } } },
  ]);

  await app.press("label:Edit Movie");
  await app.press("label:Set volume");
  await app.press("Save preset");
  await app.waitFor("LG UltraFine off, DELL S2721DGF 60%");

  await app.press("label:Edit Movie");
  await app.press("Delete preset");
  await app.waitFor("Delete Movie?");
  await app.press("Delete preset");
  await app.waitFor("No presets yet.");
});

test("a preset that fails in part says so", async () => {
  const app = await openPcTab();
  await app.press("New preset");
  await app.type("label:Name", "Work");
  await app.press("Save preset");
  await app.waitFor("Work saved");

  await control("refuse", true);
  await app.press("Work");
  await app.waitFor("Some of Work didn't apply");
});

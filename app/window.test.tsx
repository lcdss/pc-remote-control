import { beforeEach, expect, test } from "nsh/test";
import { openOnPc, openOnPhone } from "./test-app";
import { control, PC_ADDRESS } from "./test-pc";

beforeEach(async () => {
  await control("reset");
});

async function openWindow() {
  const app = await openOnPc();
  await app.waitFor("Sintel");

  return app;
}

test("the pairing code shows in two groups and pairs a device", async () => {
  const app = await openWindow();

  await app.press("label:Devices, 0 connected");
  await app.press("Pair a device");
  await app.waitFor("Get a new code");
  const groups = app.texts().filter((text) => /^\d{3}$/.test(text));
  expect(groups).toHaveLength(2);

  const phone = await openOnPhone({ connection: JSON.stringify({ address: PC_ADDRESS, name: "Phone" }) });
  await phone.type("label:Pairing code", groups.join(""));
  await phone.press("Pair");
  await phone.waitFor("Sintel");
});

test("the window goes on after it disconnects every device", async () => {
  const app = await openWindow();
  const key = await control("key");

  await app.press("label:Devices, 0 connected");
  await app.press("Disconnect all devices");
  await app.press("Disconnect all");
  await app.waitFor("All devices disconnected");
  expect(await control("key")).not.toBe(key);

  await app.wait(300);
  expect(app.shows("The service isn't answering")).toBe(false);
  await app.press("label:Mute");
  await app.waitFor("label:Unmute");
});

test("the Players sheet follows the picked player", async () => {
  const app = await openWindow();

  await app.press("label:Players");
  await app.press("Nightcall");
  await app.press("label:Show the player on the PC");

  expect(await control("log")).toEqual([{ player: { name: "spotify", command: { command: "raise" } } }]);
});

test("the window tells what takes the PC down, until it's back", async () => {
  const app = await openWindow();

  await control("goingDown", "suspend");
  await app.waitFor("Suspending");

  await control("reset");
  await app.waitFor("Sintel");
});

test("only the window asks before it turns off the last monitor", async () => {
  const app = await openOnPc();
  await app.waitFor("Sintel");

  await app.press("label:Turn off LG UltraFine");
  await app.waitFor("Off");
  await app.press("label:Turn off DELL S2721DGF");
  await app.waitFor("Turn off DELL S2721DGF?");
  expect(await control("log")).toHaveLength(1);

  await app.press("Turn off >> nth=0");
  await app.waitFor("label:Turn on DELL S2721DGF");
  expect(app.shows("Turn off DELL S2721DGF?")).toBe(false);
});

test("the wheel moves a slider and sends once", async () => {
  const app = await openWindow();

  for (let turn = 0; turn < 3; turn += 1) {
    await app.wheel("role:adjustable[PC volume]", { y: -50 });
  }

  await app.wait(500);
  expect(await control("log")).toEqual([{ sound: { volume: 43 } }]);
});

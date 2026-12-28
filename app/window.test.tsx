import { beforeEach, expect, test } from "nsh/test";
import { openOnCode, openOnPc } from "./test-app";
import { control } from "./test-pc";

beforeEach(async () => {
  await control("reset");
});

async function openWindow() {
  const app = await openOnPc();
  await app.waitFor("Sintel");

  return app;
}

const codeOf = (app: { texts: () => string[] }) => app.texts().filter((text) => /^\d{3}$/.test(text)).join("");

test("a phone's request opens its code, until the phone pairs", async () => {
  const app = await openWindow();

  const phone = await openOnCode();
  await app.waitFor("My phone wants to connect");
  const first = codeOf(app);

  await phone.press("Ask for a new code");
  await app.waitUntil(() => codeOf(app) !== first);

  await phone.type("label:6-digit code", codeOf(app));
  await app.waitFor("My phone connected");
  expect(app.shows("My phone wants to connect")).toBe(false);
});

test("a phone's request doesn't replace an open sheet", async () => {
  const app = await openWindow();
  await app.press("label:Players");

  await openOnCode();
  await app.wait(300);
  expect(app.shows("My phone wants to connect")).toBe(false);
});

test("the Devices sheet shows a code, and who asks for it", async () => {
  const app = await openWindow();
  await app.press("label:Devices, 0 connected");
  await app.waitFor("Pair a phone");

  await app.press("Show a code now");
  await app.waitFor("Get a new code");
  const code = codeOf(app);
  expect(code).toHaveLength(6);

  await openOnCode();
  await app.waitFor("My phone wants to connect. Type this code on it:");
  expect(codeOf(app)).toBe(code);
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

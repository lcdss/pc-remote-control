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

test("the PC locks from the phone", async () => {
  const app = await openPcTab();

  await app.press("Lock");
  await app.waitFor("PC locked");

  expect(await control("log")).toEqual([{ power: "lock" }]);
});

test("a delayed action shows until it's canceled", async () => {
  const app = await openPcTab();

  await app.press("Suspend");
  await app.press("30 min");
  await app.press("Suspend in 30 min");
  await app.waitFor("Suspend scheduled");
  expect(app.texts().some((text) => /^At \d\d:\d\d, in 30 min$/.test(text))).toBe(true);

  await app.press("Reboot");
  await app.waitFor("Cancel it");
  await app.press("Cancel it");
  await app.waitFor("Suspend canceled");
  await app.waitFor("Suspend scheduled", { state: "gone" });

  expect(await control("log")).toEqual([{ power: { start: { action: "suspend", delay: 30 } } }, { power: "cancel" }]);
});

test("an action can wait for a track", async () => {
  const app = await openPcTab();

  await app.press("Power off");
  await app.press("After media");
  await app.press("Spotify, paused, 14 min left");
  await app.press("Power off after it ends");
  await app.waitFor("Power off scheduled");
  await app.waitFor("1 min after Nightcall ends, paused");

  await control("notice", { action: "poweroff", track: "Nightcall", reason: "skipped" });
  await app.waitFor("Power off canceled: Nightcall was skipped");
});

test("a custom delay takes whole minutes", async () => {
  const app = await openPcTab();

  await app.press("Reboot");
  await app.press("Custom");
  await app.press("Reboot later");
  await app.waitFor("Enter whole minutes, 1 or more.");
  expect(await control("log")).toEqual([]);

  await app.type("label:Minutes from now", "45");
  await app.press("Reboot in 45 min");
  await app.waitFor("Reboot scheduled");
});

test("nothing to wait for keeps the button off", async () => {
  const app = await openPcTab();
  await control("players", []);

  await app.press("Suspend");
  await app.press("After media");
  await app.waitFor("Nothing is playing. Start something on the PC first.");

  await expect(app.press("Suspend after it ends")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
});

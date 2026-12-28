import { beforeEach, expect, open, test } from "nsh/test";
import { control, PC_ADDRESS } from "./test-pc";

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
  await app.waitFor("Can't reach the PC");
  await app.waitFor("Sintel");
});

test("a command changes the PC, and a refused one tells why", async () => {
  const app = await openPaired();

  await app.press("label:Pause VLC media player");
  await app.waitFor("label:Play VLC media player");
  expect(await control("log")).toEqual([{ player: { name: "vlc", command: { command: "pause" } } }]);

  await control("refuse", true);
  await app.press("label:Play VLC media player");
  await app.waitFor("That didn't work: The PC said no");
});

test("quick steps are sent once", async () => {
  const app = await openPaired();

  await app.press("label:Raise VLC media player volume");
  await app.press("label:Raise VLC media player volume");
  await app.waitFor("60%");
  await app.wait(500);

  const command = { command: "volume", value: 60 };
  expect(await control("log")).toEqual([{ player: { name: "vlc", command } }]);
});

test("a slider goes back when the PC refuses the value", async () => {
  const app = await openPaired();
  await control("refuse", true);

  await app.press("label:Raise VLC media player volume");
  await app.waitFor("55%");
  await app.waitFor("50%");
});

test("dragging a slider sends where it stops", async () => {
  const app = await openPaired();
  const slider = "role:adjustable[VLC media player volume]";
  const width = app.layout(slider)?.width ?? 0;

  await app.drag(slider, { x: width / 4, y: 0 });
  await app.wait(300);

  const shown = Number.parseInt(app.accessibility(slider)?.value ?? "", 10);
  const command = { command: "volume", value: shown };
  expect(shown).toBeGreaterThan(65);
  expect(await control("log")).toEqual([{ player: { name: "vlc", command } }]);
});

test("the wheel and the keyboard change a slider", async () => {
  const app = await openOnPc();
  await app.waitFor("Sintel");
  await app.press("PC");

  await app.wheel("role:adjustable[Volume]", { y: -100 });
  await app.waitFor("42%");

  // Past the three themes
  for (let stop = 0; stop < 4; stop += 1) {
    await app.keyboard.press("tab");
  }

  await app.keyboard.press("pagedown");
  await app.waitFor("32%");
});

test("the window stays until the PC takes the step that still waits", async () => {
  const app = await openOnPc();
  await app.waitFor("Sintel");
  await control("delay", 400);

  await app.press("label:Raise VLC media player volume");
  await app.window("main").pressClose();
  await app.wait(200);
  expect(app.window("main").state()).not.toBeNull();
  await app.waitUntil(() => app.window("main").state() === null);

  const command = { command: "volume", value: 55 };
  expect(await control("log")).toEqual([{ player: { name: "vlc", command } }]);
});

test("Back returns to Media", async () => {
  const app = await openPaired();

  await app.press("PC");
  await app.waitFor("LG UltraFine");
  await app.back();
  await app.waitFor("Sintel");
});

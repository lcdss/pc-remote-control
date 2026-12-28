import { beforeEach, expect, open, test } from "nsh/test";
import type { Connection } from "./src/connection";
import { wakeRuns } from "./src/wake-pattern";
import { openOnCode, openOnPc, openOnPhone, openPaired, pairedWith } from "./test-app";
import { control, PC_ADDRESS } from "./test-pc";

beforeEach(async () => {
  await control("reset");
});

/** Waits for the PC to get the phone's request. */
async function shownCode() {
  for (;;) {
    const code = await control("code");

    if (code) {
      return String(code);
    }
  }
}

test("a phone finds the PC, asks for a code and pairs on its last digit", async () => {
  const app = await openOnPhone();

  await app.waitFor("192.168.77.1:18112");
  await app.press("192.168.77.1:18112");
  await app.waitFor("Type the code from your PC");
  await app.type("label:6-digit code", await shownCode());
  await app.waitFor("Sintel");

  expect(JSON.parse(app.storage().connection).name).toBe("My phone");
});

test("a typed address has to answer", async () => {
  const app = await openOnPhone();

  await app.press("Type the address instead");
  await app.type("label:PC address", "127.0.0.1:1");
  await app.press("Connect");
  await app.waitFor(
    "Nothing answers at 127.0.0.1:1. Check the address, and that this phone is on the same network.",
  );

  await app.clear("label:PC address");
  await app.type("label:PC address", PC_ADDRESS);
  await app.press("Connect");
  await app.waitFor("Type the code from your PC");
  await app.type("label:6-digit code", await shownCode());
  await app.waitFor("Sintel");
});

test("a wrong code can be typed again, or replaced", async () => {
  const app = await openOnCode();
  const first = await shownCode();

  await app.type("label:6-digit code", first === "000000" ? "000001" : "000000");
  await app.waitFor("Wrong or expired code. Type it again or ask for a new one.");

  await app.press("Ask for a new code");
  await app.waitFor(`New code on ${PC_ADDRESS}`);
  expect(app.value("label:6-digit code")).toBe("");
  await app.type("label:6-digit code", await shownCode());
  await app.waitFor("Sintel");
});

const OTHER_CERTIFICATE = "00".repeat(32);

async function expectNewPairing(connection: Connection) {
  const app = await openOnPhone({ connection: JSON.stringify(connection) });

  await app.waitFor("Connect to your PC");
  expect(JSON.parse(app.storage().connection)).toEqual({ address: PC_ADDRESS, name: "Phone" });
}

test("a rejected key leads back to the search, and keeps the phone's name", async () => {
  await expectNewPairing({ ...(await pairedWith(PC_ADDRESS)), key: "old" });
});

test("a PC with another certificate has to be paired with again", async () => {
  await expectNewPairing({ ...(await pairedWith(PC_ADDRESS)), certificate: OTHER_CERTIFICATE });
});

test("a new name reaches the PC", async () => {
  // Not the address of this PC itself, which only the window uses
  const connection = await pairedWith("192.168.77.1:18112");
  const phone = await openOnPhone({ connection: JSON.stringify(connection) });
  await phone.waitFor("Sintel");
  const window = await openOnPc();
  await window.waitFor("label:Devices, 1 connected");

  await phone.press("Connected");
  await phone.press("Rename this phone");
  await phone.clear("label:Name");
  await phone.type("label:Name", "Tablet");
  await phone.press("Save name");
  await phone.waitFor("Tablet");

  await window.press("label:Devices, 1 connected");
  await window.waitFor("Tablet");
});

test("the window connects by itself, and again after the connection drops", async () => {
  const app = await openOnPc();
  await app.waitFor("Sintel");

  await control("drop");
  await app.waitFor("The service isn't answering");
  await app.waitFor("Sintel");
});

test("the wake pattern draws the bits of the address", () => {
  expect(wakeRuns("80:00:00:00:01:C3")).toEqual([
    { start: 0, length: 1 },
    { start: 39, length: 3 },
    { start: 46, length: 2 },
  ]);
});

/** Nothing answers there, not even to refuse. */
const SILENT = "192.168.99.1:1";
const WAKE = { mac: "02:00:00:00:00:01", broadcast: "127.0.0.1" };

const openWithoutPc = (address: string) =>
  open("./App.tsx", {
    platform: "android",
    network: "live",
    storage: { connection: JSON.stringify({ address, key: "key", certificate: OTHER_CERTIFICATE, wake: WAKE }) },
    clock: {},
  });

test("turning the PC on can be tried again once it takes too long", async () => {
  const app = await openWithoutPc(SILENT);
  await app.waitFor("Can't reach the PC", { timeout: 10_000 });

  await app.press("Turn on");
  await app.waitFor("Starting the PC");
  expect(app.shows("Turn on")).toBe(false);

  await app.clock?.fastForward(120_000);
  await app.waitFor("The PC didn't answer");
  expect(app.shows("Try again")).toBe(true);
});

test("a PC that refuses the connection has the app closed", async () => {
  const app = await openWithoutPc("127.0.0.1:1");

  await app.waitFor("The app is closed on the PC");
});

test("without Wi-Fi the phone says so", async () => {
  const app = await openWithoutPc(SILENT);
  await app.setNetworkState({ kind: "cellular" });

  await app.waitFor("This phone isn't on Wi-Fi", { timeout: 10_000 });
});

test("the remote opens only while someone is logged in", async () => {
  const app = await openPaired();
  await app.press("Connected");
  await app.waitFor("Change address");

  await control("session", false);
  await app.waitFor("Log in there and the remote opens by itself.");
  expect(app.shows("Rename this phone")).toBe(false);

  await control("session", true);
  await app.waitFor("Sintel");
});

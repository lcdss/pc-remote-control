import { beforeEach, expect, open, test } from "nsh/test";
import { wakeRuns } from "./src/wake-pattern";
import { openOnPc, openOnPhone } from "./test-app";
import { control, PC_ADDRESS } from "./test-pc";

beforeEach(async () => {
  await control("reset");
});

test("a phone connects, pairs and shows the players", async () => {
  const app = await openOnPhone();

  await app.press("Type the address instead");
  await app.type("label:PC address", PC_ADDRESS);
  await app.press("Connect");
  await app.waitFor("Enter the pairing code");
  await app.type("label:Name for this device", "Phone");
  await app.type("label:Pairing code", String(await control("pair")));
  await app.press("Pair");
  await app.waitFor("Sintel");

  expect(JSON.parse(app.storage().connection).name).toBe("Phone");
});

test("a wrong code can be typed again", async () => {
  const app = await openOnPhone({ connection: JSON.stringify({ address: PC_ADDRESS, name: "Phone" }) });
  const code = String(await control("pair"));

  await app.type("label:Pairing code", code === "000000" ? "000001" : "000000");
  await app.press("Pair");
  await app.waitFor("Wrong or expired code. Get a new one on the PC and try again.");

  await app.clear("label:Pairing code");
  await app.type("label:Pairing code", code);
  await app.press("Pair");
  await app.waitFor("Sintel");
});

test("a phone finds the PC while it shows a code", async () => {
  const app = await openOnPhone();
  await app.wait(2_500);
  expect(app.shows("Looking for your PC")).toBe(true);

  const code = String(await control("pair"));
  await app.waitFor("192.168.77.1:18112");
  await app.press("Connect to this PC");
  await app.type("label:Name for this device", "Phone");
  await app.type("label:Pairing code", code);
  await app.press("Pair");
  await app.waitFor("Sintel");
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

test("the wake pattern draws the bits of the address", () => {
  expect(wakeRuns("80:00:00:00:01:C3")).toEqual([
    { start: 0, length: 1 },
    { start: 39, length: 3 },
    { start: 46, length: 2 },
  ]);
});

test("turning the PC on can be tried again once it takes too long", async () => {
  const connection = {
    address: "127.0.0.1:1",
    key: "key",
    wake: { mac: "02:00:00:00:00:01", broadcast: "127.0.0.1" },
  };
  const app = await open("./App.tsx", {
    platform: "android",
    network: "live",
    storage: { connection: JSON.stringify(connection) },
    clock: {},
  });
  await app.waitFor("Can't reach the PC");

  await app.press("Turn on");
  await app.waitFor("Waiting for the PC");
  expect(app.shows("Turn on")).toBe(false);

  await app.clock?.fastForward(60_000);
  await app.waitFor("Still waiting for the PC");
  expect(app.shows("Try again")).toBe(true);
});

import { beforeEach, expect, test } from "nsh/test";
import { openOnPc, openOnPhone } from "./test-app";
import { control, PC_ADDRESS } from "./test-pc";

beforeEach(async () => {
  await control("reset");
});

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
  await app.waitFor("The service isn't answering");
  await app.waitFor("Sintel");
});

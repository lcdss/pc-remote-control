import { beforeEach, expect, test } from "nsh/test";
import { openPaired } from "./test-app";
import { control } from "./test-pc";

beforeEach(async () => {
  await control("reset");
});

test("the phone tells why the PC went down, until it's back", async () => {
  const app = await openPaired();

  await control("goingDown", "suspend");
  await app.waitFor("The PC is suspended");
  await app.wait(3_500);
  expect(app.shows("The PC is suspended")).toBe(true);

  await control("reset");
  await app.waitFor("Sintel");
  await control("drop");
  await app.waitFor("Can't reach the PC");
});

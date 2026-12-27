import type { FormEvent } from "react";
import { normalizeAddress, setConnection } from "../connection";
import { Button } from "./ui";

export function Connect() {
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const address = new FormData(event.currentTarget).get("address");

    setConnection({ address: normalizeAddress(String(address)) });
  };

  return (
    <form className="flex flex-col gap-3 p-2 text-white" onSubmit={onSubmit}>
      <label htmlFor="address">PC address</label>
      <input
        id="address"
        name="address"
        className="px-2 py-3"
        placeholder="192.168.1.100"
        autoCapitalize="none"
        autoCorrect="off"
        required
        pattern=".*\S.*"
      />
      <Button type="submit">Connect</Button>
    </form>
  );
}

import type { FormEvent } from "react";
import { type Connection, normalizeAddress, setConnection } from "../connection";
import { Button } from "./ui";

interface ConnectProps {
  /** Kept when only the address changes. */
  connection: Connection | null;
  onConnect: () => void;
}

export function Connect({ connection, onConnect }: ConnectProps) {
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const address = new FormData(event.currentTarget).get("address");

    setConnection({ ...connection, address: normalizeAddress(String(address)) });
    onConnect();
  };

  return (
    <form className="flex flex-col gap-3 p-2 text-white" onSubmit={onSubmit}>
      <label htmlFor="address">PC address</label>
      <input
        id="address"
        name="address"
        className="px-2 py-3"
        defaultValue={connection?.address}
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

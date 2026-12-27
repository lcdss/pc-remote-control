import { type FormEvent, useState } from "react";
import { pair } from "../api";
import { setConnection } from "../connection";
import { Button } from "./ui";

export function Pair({ address }: { address: string }) {
  const [failed, setFailed] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const code = new FormData(event.currentTarget).get("code");

    try {
      const { key, wake } = await pair({ code: String(code) });

      setConnection({ address, key, wake });
    } catch (err) {
      console.error(err);
      setFailed(true);
    }
  };

  return (
    <form className="flex flex-col gap-3 p-2 text-white" onSubmit={onSubmit}>
      <label htmlFor="code">On the PC, open the app, press "Pair device" and type the code here</label>
      <input
        id="code"
        name="code"
        className="px-2 py-3"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        pattern="\d{6}"
        required
      />
      {failed && <span className="text-rose-200">Wrong or expired code, or {address} can't be reached</span>}
      <Button type="submit">Pair</Button>
      <Button onClick={() => setConnection(null)}>Change address</Button>
    </form>
  );
}

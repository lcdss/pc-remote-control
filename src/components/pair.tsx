import { type FormEvent, useState } from "react";
import { pair } from "../api";
import { setConnection } from "../connection";
import { Button } from "./ui";

interface PairProps {
  address: string;
  name?: string;
  onChangeAddress: () => void;
}

export function Pair({ address, name, onChangeAddress }: PairProps) {
  const [failed, setFailed] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const form = new FormData(event.currentTarget);
    const code = String(form.get("code"));
    const name = String(form.get("name")).trim();

    try {
      const { key, wake } = await pair({ code });

      setConnection({ address, key, wake, name });
    } catch (err) {
      console.error(err);
      setFailed(true);
    }
  };

  return (
    <form className="flex flex-col gap-3 p-2 text-white" onSubmit={onSubmit}>
      <label htmlFor="name">A name for this device, shown on the PC</label>
      <input
        id="name"
        name="name"
        className="px-2 py-3"
        placeholder="My phone"
        defaultValue={name}
        autoComplete="off"
        maxLength={40}
        required
        pattern=".*\S.*"
      />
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
      <Button onClick={onChangeAddress}>Change address</Button>
    </form>
  );
}

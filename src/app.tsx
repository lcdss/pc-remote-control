import { type FormEvent, useEffect, useState } from "react";
import { PlayerControl } from "./components/player-control";
import { Button } from "./components/ui";
import type { PlayerInfo, SystemAction } from "./types";

export default function App() {
  const [players, setPlayers] = useState<PlayerInfo[]>([]);

  useEffect(() => {
    const id = setInterval(async () => {
      setPlayers(await (await fetch("http://localhost:1111/media-player")).json());
    }, 1000);

    return () => clearInterval(id);
  }, []);

  async function executeSystemAction(event: FormEvent<HTMLFormElement>, action: SystemAction) {
    event.preventDefault();

    const formData = new FormData(event.currentTarget);
    const delay = Number.parseInt(formData.get("delay")?.toString() || "0");

    await fetch(`http://localhost:1111/system/${action}`, {
      method: "post",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delay }),
    });
  }

  async function cancelSystemAction(action: SystemAction) {
    await fetch(`http://localhost:1111/system/${action}/cancel`);
  }

  return (
    <div className="p-2 text-white">
      <div>
        <h2>System</h2>
        <div className="mb-5 grid grid-cols-1 gap-y-2">
          <form
            className="grid grid-cols-3 items-center border border-light-50 border-rounded border-solid p-2"
            onSubmit={(e) => executeSystemAction(e, "poweroff")}
            method="post"
          >
            <fieldset className="border-none">
              <label>Delay (seconds):</label>
              <input className="ml-2 w-16 px-2 py-3" type="number" name="delay" defaultValue={60} />
            </fieldset>
            <Button type="submit">Shutdown</Button>
            <Button className="ml-2" onClick={() => cancelSystemAction("poweroff")}>
              Cancel
            </Button>
          </form>

          <form
            className="grid grid-cols-3 items-center border border-light-50 border-rounded border-solid p-2"
            onSubmit={(e) => executeSystemAction(e, "reboot")}
            method="post"
          >
            <fieldset className="border-none">
              <label>Delay (seconds):</label>
              <input className="ml-2 w-16 px-2 py-3" type="number" name="delay" defaultValue={60} />
            </fieldset>
            <Button type="submit">Restart</Button>
            <Button className="ml-2" onClick={() => cancelSystemAction("reboot")}>
              Cancel
            </Button>
          </form>

          <form
            className="grid grid-cols-3 items-center border border-light-50 border-rounded border-solid p-2"
            onSubmit={(e) => executeSystemAction(e, "suspend")}
            method="post"
          >
            <fieldset className="border-none">
              <label>Delay (seconds):</label>
              <input className="ml-2 w-16 px-2 py-3" type="number" name="delay" defaultValue={60} />
            </fieldset>
            <Button type="submit">Sleep</Button>
            <Button className="ml-2" onClick={() => cancelSystemAction("suspend")}>
              Cancel
            </Button>
          </form>

          <form
            className="grid grid-cols-3 items-center border border-light-50 border-rounded border-solid p-2"
            onSubmit={(e) => executeSystemAction(e, "turnon")}
            method="post"
          >
            <fieldset className="border-none">
              <label>Delay (seconds):</label>
              <input className="ml-2 w-16 px-2 py-3" type="number" name="delay" defaultValue={60} />
            </fieldset>
            <Button type="submit">Turn On</Button>
          </form>
        </div>
      </div>

      <div>
        <h2>Players</h2>
        <div className="grid grid-cols-1 gap-y-2">
          {players.map((player) => (
            <PlayerControl key={player.name} info={player} />
          ))}
        </div>
      </div>
    </div>
  );
}

import { type FormEvent, useEffect, useState } from "react";
import { Button } from "./components/ui";
import { PlayerControl } from "./components/player-control";
import { PlayerInfo, SystemAction } from "./types";

export default function App() {
  const [players, setPlayers] = useState<PlayerInfo[]>([]);

  useEffect(() => {
    const id = setInterval(async () => {
      setPlayers(
        await (await fetch("http://localhost:1111/media-player")).json()
      );
    }, 1000);

    return () => clearInterval(id);
  }, []);

  async function executeSystemAction(
    event: FormEvent<HTMLFormElement>,
    action: SystemAction
  ) {
    event.preventDefault();

    const formData = new FormData(event.currentTarget);
    const delay = parseInt(formData.get("delay")?.toString() || "0");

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
    <div className="p-2 text-white bg-dark-500">
      <div>
        <h2>System</h2>
        <div className="grid grid-cols-1 gap-y-2 mb-5">
          <form
            className="grid grid-cols-3 border border-solid border-light-50 border-rounded p-2 items-center"
            onSubmit={(e) => executeSystemAction(e, "poweroff")}
            method="post"
          >
            <fieldset className="border-none">
              <label>Delay (seconds):</label>
              <input
                className="py-3 px-2"
                type="number"
                name="delay"
                defaultValue={0}
              />
            </fieldset>
            <Button type="submit">Shutdown</Button>
            <Button onClick={() => cancelSystemAction("poweroff")}>
              Cancel
            </Button>
          </form>

          <form
            className="grid grid-cols-3 border border-solid border-light-50 border-rounded p-2 items-center"
            onSubmit={(e) => executeSystemAction(e, "reboot")}
            method="post"
          >
            <fieldset className="border-none">
              <label>Delay (seconds):</label>
              <input
                className="py-3 px-2"
                type="number"
                name="delay"
                defaultValue={0}
              />
            </fieldset>
            <Button type="submit">Restart</Button>
            <Button onClick={() => cancelSystemAction("reboot")}>Cancel</Button>
          </form>

          <form
            className="grid grid-cols-3 border border-solid border-light-50 border-rounded p-2 items-center"
            onSubmit={(e) => executeSystemAction(e, "suspend")}
            method="post"
          >
            <fieldset className="border-none">
              <label>Delay (seconds):</label>
              <input
                className="py-3 px-2"
                type="number"
                name="delay"
                defaultValue={0}
              />
            </fieldset>
            <Button type="submit">Sleep</Button>
            <Button onClick={() => cancelSystemAction("suspend")}>
              Cancel
            </Button>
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

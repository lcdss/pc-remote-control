import { useEffect, useState } from "react";
import { listMediaPlayers } from "../api";
import type { PlayerInfo } from "../types";
import { PlayerControl } from "./player-control";

export function MediaPlayers() {
  const [players, setPlayers] = useState<PlayerInfo[]>([]);

  useEffect(() => {
    const id = setInterval(() => {
      listMediaPlayers()
        .then((data) => {
          setPlayers(data);
        })
        .catch(() => {
          setPlayers([]);
        });
    }, 250);

    return () => clearInterval(id);
  }, []);

  return (
    <div className="grid grid-cols-1 gap-y-2">
      {players.map((player) => (
        <PlayerControl key={player.name} info={player} />
      ))}
    </div>
  );
}
